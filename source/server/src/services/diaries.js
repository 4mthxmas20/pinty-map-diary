// Diaries for Play mode: text and/or a hand drawing at a place, with a
// visibility the author chooses. One SQL rule (diary_visible_to) decides who
// can read what; a diary drawn together on a board carries its strokes.
const { query } = require('../config/db');
const ApiError = require('../utils/ApiError');
const { cleanStroke } = require('../utils/drawing');

const SELECT = `
  SELECT d.id, d.place_id AS "placeId", d.title, d.body, d.drawing, d.visibility,
         d.created_at AS "createdAt", d.updated_at AS "updatedAt",
         d.author_id = $1 AS "isMine",
         json_build_object('id', u.id, 'username', u.username, 'displayName', u.display_name) AS author,
         CASE WHEN d.board_id IS NULL THEN NULL ELSE json_build_object(
           'id', d.board_id,
           'members', (SELECT json_agg(json_build_object('id', mu.id, 'displayName', mu.display_name) ORDER BY bm.joined_at, mu.id)
                       FROM board_members bm JOIN users mu ON mu.id = bm.user_id WHERE bm.board_id = d.board_id),
           'strokes', COALESCE((SELECT json_agg(bs.stroke ORDER BY bs.id) FROM board_strokes bs WHERE bs.board_id = d.board_id), '[]'::json)
         ) END AS board
  FROM diaries d JOIN users u ON u.id = d.author_id`;

async function listForPlace(viewerId, placeId) {
  const { rows } = await query(
    `${SELECT} WHERE d.place_id = $2 AND diary_visible_to(d, $1) ORDER BY d.created_at DESC, d.id DESC`,
    [viewerId, placeId],
  );
  return rows;
}

async function get(viewerId, diaryId) {
  const { rows } = await query(`${SELECT} WHERE d.id = $2 AND diary_visible_to(d, $1)`, [viewerId, diaryId]);
  return rows[0] || null;
}

const drawingJson = (drawing) => (drawing === undefined ? undefined : drawing && drawing.length ? JSON.stringify(drawing.map(cleanStroke)) : null);

function checkNotEmpty({ body, drawing }) {
  if (!body && !(drawing && drawing.length)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Write something or draw something', [{ field: 'body', message: 'Write something or draw something' }]);
  }
}

async function create(authorId, placeId, { title = '', body = '', drawing = null, visibility = 'friends' }) {
  checkNotEmpty({ body, drawing });
  const { rows } = await query(
    `INSERT INTO diaries (place_id, author_id, title, body, drawing, visibility)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [placeId, authorId, title, body, drawingJson(drawing), visibility],
  );
  return get(authorId, rows[0].id);
}

// Loads the diary and the map it belongs to, for the shared map-role check
async function load(diaryId) {
  const { rows } = await query(
    `SELECT d.id, d.author_id, d.board_id, d.body, d.drawing, p.map_id
     FROM diaries d JOIN places p ON p.id = d.place_id WHERE d.id = $1`,
    [diaryId],
  );
  return rows[0] || null;
}

async function update(diary, viewerId, changes) {
  if (diary.author_id !== viewerId) throw new ApiError(403, 'NOT_AUTHOR', 'Only the author can edit this diary');
  if (!diary.board_id) {
    checkNotEmpty({
      body: changes.body ?? diary.body,
      drawing: changes.drawing === undefined ? diary.drawing : changes.drawing,
    });
  }
  await query(
    `UPDATE diaries SET
       title      = COALESCE($2, title),
       body       = COALESCE($3, body),
       drawing    = CASE WHEN $4::boolean THEN $5::jsonb ELSE drawing END,
       visibility = COALESCE($6, visibility)
     WHERE id = $1`,
    [diary.id, changes.title ?? null, changes.body ?? null, changes.drawing !== undefined,
      drawingJson(changes.drawing) ?? null, changes.visibility ?? null],
  );
  return get(viewerId, diary.id);
}

// The author can delete; so can the map's owner (keeping their map tidy)
async function remove(diary, viewerId, mapRole) {
  if (diary.author_id !== viewerId && mapRole !== 'owner') {
    throw new ApiError(403, 'FORBIDDEN', 'Only the author or the map owner can delete this diary');
  }
  // A diary drawn together goes with its board (and the board's strokes)
  if (diary.board_id) await query('DELETE FROM boards WHERE id = $1', [diary.board_id]);
  else await query('DELETE FROM diaries WHERE id = $1', [diary.id]);
}

module.exports = { listForPlace, get, create, load, update, remove };
