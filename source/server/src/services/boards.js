// Shared drawing boards: friends at a place draw on one canvas together.
// While drawing, browsers stream their pen points to each other through Ably;
// each finished stroke is saved here so late joiners (and polling clients)
// get the whole picture. The host saves the board as a shared diary.
const { query, withTransaction } = require('../config/db');
const ApiError = require('../utils/ApiError');
const realtime = require('./realtime');
const { checkInvitable } = require('./sessions');
const { cleanStroke, MAX_STROKES } = require('../utils/drawing');

const channel = (boardId) => `pinty:board:${boardId}`;

async function announce(boardId, extraUserIds = []) {
  await realtime.publish([channel(boardId), ...extraUserIds.map(realtime.userChannel)], 'update', { boardId });
}

async function load(boardId) {
  const { rows } = await query(
    `SELECT b.id, b.place_id, b.host_id, b.status, p.map_id, p.name AS place_name
     FROM boards b JOIN places p ON p.id = b.place_id WHERE b.id = $1`,
    [boardId],
  );
  return rows[0] || null;
}

async function isMember(boardId, userId) {
  const { rowCount } = await query('SELECT 1 FROM board_members WHERE board_id = $1 AND user_id = $2', [boardId, userId]);
  return rowCount > 0;
}

async function start(hostId, place, memberIds = []) {
  const invitees = [...new Set(memberIds)];
  for (const id of invitees) await checkInvitable(hostId, id, place.map_id);
  const boardId = await withTransaction(async (client) => {
    const { rows } = await client.query('INSERT INTO boards (place_id, host_id) VALUES ($1, $2) RETURNING id', [place.id, hostId]);
    for (const userId of [hostId, ...invitees]) {
      await client.query('INSERT INTO board_members (board_id, user_id) VALUES ($1, $2)', [rows[0].id, userId]);
    }
    return rows[0].id;
  });
  await announce(boardId, invitees);
  return boardId;
}

// Strokes after a given id (for polling clients), or all of them
async function strokes(boardId, afterId = 0) {
  const { rows } = await query(
    'SELECT id, user_id AS "userId", stroke FROM board_strokes WHERE board_id = $1 AND id > $2 ORDER BY id',
    [boardId, afterId],
  );
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}

async function state(boardId) {
  const { rows: [b] } = await query(
    `SELECT b.id, b.status, b.host_id AS "hostId", b.started_at AS "startedAt", b.updated_at AS "updatedAt",
            (SELECT d.id FROM diaries d WHERE d.board_id = b.id) AS "diaryId",
            json_build_object('id', p.id, 'name', p.name, 'mapId', p.map_id) AS place
     FROM boards b JOIN places p ON p.id = b.place_id WHERE b.id = $1`,
    [boardId],
  );
  const { rows: members } = await query(
    `SELECT u.id, u.username, u.display_name AS "displayName"
     FROM board_members bm JOIN users u ON u.id = bm.user_id
     WHERE bm.board_id = $1 ORDER BY bm.joined_at, u.id`,
    [boardId],
  );
  return { ...b, members, strokes: await strokes(boardId) };
}

async function activeFor(userId) {
  const { rows } = await query(
    `SELECT b.id, b.host_id AS "hostId", hu.display_name AS "hostName",
            p.id AS "placeId", p.name AS "placeName", p.map_id AS "mapId"
     FROM board_members bm
     JOIN boards b ON b.id = bm.board_id AND b.status = 'open'
     JOIN places p ON p.id = b.place_id
     JOIN maps m   ON m.id = p.map_id
     LEFT JOIN users hu ON hu.id = b.host_id
     LEFT JOIN map_members mm ON mm.map_id = m.id AND mm.user_id = $1
     WHERE bm.user_id = $1 AND (m.owner_id = $1 OR (m.visibility = 'shared' AND mm.user_id IS NOT NULL))
     ORDER BY b.started_at DESC`,
    [userId],
  );
  return rows;
}

const requireOpen = (board) => {
  if (board.status !== 'open') throw new ApiError(409, 'BOARD_CLOSED', 'This board has been saved');
};

async function invite(board, inviterId, userId) {
  if (board.host_id !== inviterId) throw new ApiError(403, 'NOT_HOST', 'Only the host can invite people');
  requireOpen(board);
  await checkInvitable(inviterId, userId, board.map_id);
  try {
    await query('INSERT INTO board_members (board_id, user_id) VALUES ($1, $2)', [board.id, userId]);
  } catch (err) {
    if (err.code === '23505') throw new ApiError(409, 'CONFLICT', 'Already on this board');
    throw err;
  }
  await query('UPDATE boards SET updated_at = now() WHERE id = $1', [board.id]);
  await announce(board.id, [userId]);
}

async function leave(board, actorId, userId) {
  if (userId === board.host_id) throw new ApiError(409, 'HOST_STAYS', 'The host cannot leave; save the board instead');
  if (actorId !== userId && actorId !== board.host_id) throw new ApiError(403, 'NOT_HOST', 'Only the host can remove people');
  requireOpen(board);
  const { rowCount } = await query('DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [board.id, userId]);
  if (!rowCount) throw new ApiError(404, 'NOT_FOUND', 'Not on this board');
  await announce(board.id, [userId]);
}

async function addStroke(board, userId, stroke) {
  requireOpen(board);
  const { rows: [count] } = await query('SELECT COUNT(*)::int AS n FROM board_strokes WHERE board_id = $1', [board.id]);
  if (count.n >= MAX_STROKES) throw new ApiError(409, 'BOARD_FULL', 'This board is full');
  const { rows } = await query(
    'INSERT INTO board_strokes (board_id, user_id, stroke) VALUES ($1, $2, $3) RETURNING id',
    [board.id, userId, JSON.stringify(cleanStroke(stroke))],
  );
  await query('UPDATE boards SET updated_at = now() WHERE id = $1', [board.id]);
  await announce(board.id);
  return Number(rows[0].id);
}

// Undo: your own strokes; the host can remove any
async function removeStroke(board, userId, strokeId) {
  requireOpen(board);
  const { rows } = await query('SELECT user_id FROM board_strokes WHERE id = $1 AND board_id = $2', [strokeId, board.id]);
  if (!rows[0]) throw new ApiError(404, 'NOT_FOUND', 'Stroke not found');
  if (rows[0].user_id !== userId && board.host_id !== userId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only undo your own strokes');
  }
  await query('DELETE FROM board_strokes WHERE id = $1', [strokeId]);
  await announce(board.id);
}

// The host saves the board: it becomes a shared diary, visible as chosen
async function close(board, userId, { title = '', body = '', visibility = 'friends' }) {
  if (board.host_id !== userId) throw new ApiError(403, 'NOT_HOST', 'Only the host can save the board');
  const diaryId = await withTransaction(async (client) => {
    const { rows: [locked] } = await client.query('SELECT status FROM boards WHERE id = $1 FOR UPDATE', [board.id]);
    if (locked.status !== 'open') throw new ApiError(409, 'BOARD_CLOSED', 'This board has already been saved');
    const { rows: [diary] } = await client.query(
      `INSERT INTO diaries (place_id, author_id, board_id, title, body, visibility)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [board.place_id, userId, board.id, title || `Drawn together at ${board.place_name}`.slice(0, 100), body, visibility],
    );
    await client.query("UPDATE boards SET status = 'closed', ended_at = now(), updated_at = now() WHERE id = $1", [board.id]);
    return diary.id;
  });
  const { rows } = await query('SELECT user_id FROM board_members WHERE board_id = $1', [board.id]);
  await announce(board.id, rows.map((r) => r.user_id));
  return diaryId;
}

module.exports = {
  channel, load, isMember, start, strokes, state, activeFor, invite, leave, addStroke, removeStroke, close,
};
