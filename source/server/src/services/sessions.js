// Dining sessions: friends at the same table add dishes and rate them live,
// then each gives the place an overall score and the host saves the meal as a
// co-written entry. Members can see each other's scores inside the session;
// once saved, the entry follows the usual friends-only rules.
const { query, withTransaction } = require('../config/db');
const ApiError = require('../utils/ApiError');
const { RANK, areFriends, getMapRole } = require('./permissions');
const realtime = require('./realtime');


// Session row plus the map it belongs to (for the shared map-role check)
async function load(sessionId) {
  const { rows } = await query(
    `SELECT s.id, s.place_id, s.host_id, s.status, s.entry_id, p.map_id, p.name AS place_name
     FROM dining_sessions s JOIN places p ON p.id = s.place_id
     WHERE s.id = $1`,
    [sessionId],
  );
  return rows[0] || null;
}

async function isMember(sessionId, userId) {
  const { rowCount } = await query('SELECT 1 FROM dining_members WHERE session_id = $1 AND user_id = $2', [sessionId, userId]);
  return rowCount > 0;
}

// Same rule as inviting a co-author: the invitee is the inviter's friend and
// can write on this map (editor or owner)
async function checkInvitable(inviterId, userId, mapId) {
  if (userId === inviterId) throw new ApiError(400, 'VALIDATION_ERROR', 'You are already in this session');
  if (!(await areFriends(inviterId, userId))) {
    throw new ApiError(403, 'NOT_A_FRIEND', 'You can only invite your friends');
  }
  const role = await getMapRole(userId, mapId);
  if (!role || RANK[role] < RANK.editor) {
    throw new ApiError(403, 'NOT_AN_EDITOR', 'Everyone at the table must be an editor of this map');
  }
}

// Friends who could join a session on this map
async function invitableFriends(viewerId, mapId) {
  const { rows } = await query(
    `SELECT u.id, u.username, u.display_name AS "displayName"
     FROM friend_pairs f
     JOIN users u ON u.id = f.friend_id
     JOIN maps m  ON m.id = $2
     LEFT JOIN map_members mm ON mm.map_id = m.id AND mm.user_id = u.id
     WHERE f.user_id = $1
       AND (m.owner_id = u.id OR (m.visibility = 'shared' AND mm.role = 'editor'))
     ORDER BY u.display_name, u.id`,
    [viewerId, mapId],
  );
  return rows;
}

async function touch(client, sessionId) {
  await client.query('UPDATE dining_sessions SET updated_at = now() WHERE id = $1', [sessionId]);
}

async function memberIds(sessionId) {
  const { rows } = await query('SELECT user_id FROM dining_members WHERE session_id = $1', [sessionId]);
  return rows.map((r) => r.user_id);
}

// Tell everyone watching this session (and, for invites, the invitees) to refresh
async function announce(sessionId, extraUserIds = []) {
  const channels = [realtime.sessionChannel(sessionId), ...extraUserIds.map(realtime.userChannel)];
  await realtime.publish(channels, 'update', { sessionId });
}

async function start(hostId, place, memberIdsToInvite = []) {
  const invitees = [...new Set(memberIdsToInvite)];
  for (const id of invitees) await checkInvitable(hostId, id, place.map_id);    
  const sessionId = await withTransaction(async (client) => {
    const { rows } = await client.query(
      'INSERT INTO dining_sessions (place_id, host_id) VALUES ($1, $2) RETURNING id',
      [place.id, hostId],
    );
    const id = rows[0].id;
    for (const userId of [hostId, ...invitees]) {
      await client.query('INSERT INTO dining_members (session_id, user_id) VALUES ($1, $2)', [id, userId]);  
    }
    return id;
  });
  await announce(sessionId, invitees);
  return sessionId;
}

// Everything a member's screen shows. Members see every member's scores.
async function state(sessionId) {
  const { rows: [s] } = await query(
    `SELECT s.id, s.status, s.host_id AS "hostId", s.entry_id AS "entryId",
            s.started_at AS "startedAt", s.updated_at AS "updatedAt", s.ended_at AS "endedAt",
            json_build_object('id', p.id, 'name', p.name, 'mapId', p.map_id, 'category', p.category) AS place
     FROM dining_sessions s JOIN places p ON p.id = s.place_id
     WHERE s.id = $1`,
    [sessionId],
  );
  const { rows: members } = await query(
    `SELECT u.id, u.username, u.display_name AS "displayName", dm.overall_rating AS "overallRating"
     FROM dining_members dm JOIN users u ON u.id = dm.user_id
     WHERE dm.session_id = $1
     ORDER BY dm.joined_at, u.id`,
    [sessionId],
  );
  const { rows: dishes } = await query(
    `SELECT d.id, d.name, d.added_by AS "addedBy",
            COALESCE(json_agg(json_build_object('userId', dr.user_id, 'rating', dr.rating, 'note', dr.note)
                              ORDER BY dr.user_id) FILTER (WHERE dr.user_id IS NOT NULL), '[]'::json) AS ratings
     FROM dishes d
     LEFT JOIN dish_ratings dr ON dr.dish_id = d.id
     WHERE d.session_id = $1
     GROUP BY d.id
     ORDER BY d.created_at, d.id`,
    [sessionId],
  );
  return { ...s, members, dishes };
}

// Sessions the user is in and still going, on maps they can still see
async function activeFor(userId) {
  const { rows } = await query(
    `SELECT s.id, s.status, s.host_id AS "hostId", hu.display_name AS "hostName",
            p.id AS "placeId", p.name AS "placeName", p.map_id AS "mapId"
     FROM dining_members dm
     JOIN dining_sessions s ON s.id = dm.session_id AND s.status <> 'closed'
     JOIN places p ON p.id = s.place_id
     JOIN maps m   ON m.id = p.map_id
     LEFT JOIN users hu ON hu.id = s.host_id
     LEFT JOIN map_members mm ON mm.map_id = m.id AND mm.user_id = $1
     WHERE dm.user_id = $1 AND (m.owner_id = $1 OR (m.visibility = 'shared' AND mm.user_id IS NOT NULL))
     ORDER BY s.started_at DESC`,
    [userId],
  );
  return rows;
}

function requireStatus(session, allowed, message) {
  if (!allowed.includes(session.status)) throw new ApiError(409, 'SESSION_STATE', message);
}

async function invite(session, inviterId, userId) {
  if (session.host_id !== inviterId) throw new ApiError(403, 'NOT_HOST', 'Only the host can invite people');
  requireStatus(session, ['open'], 'Invites are only possible while ordering');
  await checkInvitable(inviterId, userId, session.map_id);
  try {
    await withTransaction(async (client) => {
      await client.query('INSERT INTO dining_members (session_id, user_id) VALUES ($1, $2)', [session.id, userId]);
      await touch(client, session.id);
    });
  } catch (err) {
    if (err.code === '23505') throw new ApiError(409, 'CONFLICT', 'Already in this session');
    throw err;
  }
  await announce(session.id, [userId]);
}

// The host can remove anyone else; members can leave. The host stays to the end.
async function removeMember(session, actorId, userId) {
  if (userId === session.host_id) throw new ApiError(409, 'HOST_STAYS', 'The host cannot leave; end the session instead');
  if (actorId !== userId && actorId !== session.host_id) {
    throw new ApiError(403, 'NOT_HOST', 'Only the host can remove people');
  }
  requireStatus(session, ['open', 'rating'], 'This session has ended');
  const { rowCount } = await withTransaction(async (client) => {
    const res = await client.query('DELETE FROM dining_members WHERE session_id = $1 AND user_id = $2', [session.id, userId]);
    await touch(client, session.id);
    return res;
  });
  if (!rowCount) throw new ApiError(404, 'NOT_FOUND', 'Not in this session');
  await announce(session.id, [userId]);
}

async function addDish(session, userId, name) {
  requireStatus(session, ['open'], 'Dishes can only be added while ordering');
  const dish = await withTransaction(async (client) => {
    const { rows } = await client.query(
      'INSERT INTO dishes (session_id, name, added_by) VALUES ($1, $2, $3) RETURNING id, name, added_by AS "addedBy"',
      [session.id, name, userId],
    );
    await touch(client, session.id);
    return rows[0];
  });
  await announce(session.id);
  return { ...dish, ratings: [] };
}

async function loadDish(session, dishId) {
  const { rows } = await query('SELECT id, added_by FROM dishes WHERE id = $1 AND session_id = $2', [dishId, session.id]);
  if (!rows[0]) throw new ApiError(404, 'NOT_FOUND', 'Dish not found');
  return rows[0];
}

async function removeDish(session, userId, dishId) {
  requireStatus(session, ['open'], 'Dishes can only be removed while ordering');
  const dish = await loadDish(session, dishId);
  if (dish.added_by !== userId && session.host_id !== userId) {
    throw new ApiError(403, 'FORBIDDEN', 'Only whoever added a dish, or the host, can remove it');
  }
  await withTransaction(async (client) => {
    await client.query('DELETE FROM dishes WHERE id = $1', [dishId]);
    await touch(client, session.id);
  });
  await announce(session.id);
}

// rating null removes the member's score for that dish
async function rateDish(session, userId, dishId, rating, note = '') {
  requireStatus(session, ['open'], 'Dishes can only be rated while ordering');
  await loadDish(session, dishId);
  await withTransaction(async (client) => {
    if (rating === null) {
      await client.query('DELETE FROM dish_ratings WHERE dish_id = $1 AND user_id = $2', [dishId, userId]);
    } else {
      await client.query(
        `INSERT INTO dish_ratings (dish_id, user_id, rating, note) VALUES ($1, $2, $3, $4)
         ON CONFLICT (dish_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, note = EXCLUDED.note, updated_at = now()`,
        [dishId, userId, rating, note],
      );
    }
    await touch(client, session.id);
  });
  await announce(session.id);
}

// Host ends ordering; everyone now gives the place an overall score
async function finish(session, userId) {
  if (session.host_id !== userId) throw new ApiError(403, 'NOT_HOST', 'Only the host can end ordering');
  requireStatus(session, ['open'], 'Ordering has already ended');
  await query("UPDATE dining_sessions SET status = 'rating', updated_at = now() WHERE id = $1", [session.id]);
  await announce(session.id);
}

async function rateOverall(session, userId, rating) {
  requireStatus(session, ['open', 'rating'], 'This session has ended');
  await withTransaction(async (client) => {
    await client.query('UPDATE dining_members SET overall_rating = $3 WHERE session_id = $1 AND user_id = $2', [session.id, userId, rating]);
    await touch(client, session.id);
  });
  await announce(session.id);
}

// Saves the meal as one co-written entry: every member is an author and their
// overall score is their rating. The text lists the dishes but never scores,
// so non-friends reading the entry still cannot see anyone's ratings.
async function close(session, userId, { title } = {}) {
  if (session.host_id !== userId) throw new ApiError(403, 'NOT_HOST', 'Only the host can save the session');
  const entryId = await withTransaction(async (client) => {
    const { rows: [locked] } = await client.query('SELECT status FROM dining_sessions WHERE id = $1 FOR UPDATE', [session.id]);
    if (locked.status === 'closed') throw new ApiError(409, 'SESSION_STATE', 'This session has already been saved');
    const { rows: members } = await client.query(
      `SELECT dm.user_id, dm.overall_rating, u.display_name
       FROM dining_members dm JOIN users u ON u.id = dm.user_id
       WHERE dm.session_id = $1 ORDER BY dm.joined_at, u.id`,
      [session.id],
    );
    const { rows: dishes } = await client.query('SELECT name FROM dishes WHERE session_id = $1 ORDER BY created_at, id', [session.id]);
    const people = members.map((m) => m.display_name).join(', ');
    const body = dishes.length
      ? `Dining session with ${people}.\n\nDishes: ${dishes.map((d) => d.name).join(' · ')}`
      : `Dining session with ${people}.`;
    const { rows: [entry] } = await client.query(
      `INSERT INTO entries (place_id, created_by, visit_date, title, body)
       VALUES ($1, $2, CURRENT_DATE, $3, $4) RETURNING id`,
      [session.place_id, userId, (title || `Dinner at ${session.place_name}`).slice(0, 100), body.slice(0, 5000)],
    );
    for (const m of members) {
      await client.query(  
        'INSERT INTO entry_authors (entry_id, user_id, rating) VALUES ($1, $2, $3)',
        [entry.id, m.user_id, m.overall_rating],
      );
    }
    await client.query(
      "UPDATE dining_sessions SET status = 'closed', entry_id = $2, ended_at = now(), updated_at = now() WHERE id = $1",
      [session.id, entry.id],
    );
    return entry.id;
  });
  await announce(session.id, await memberIds(session.id));
  return entryId;
}

module.exports = {
  checkInvitable,
  load, isMember, invitableFriends, start, state, activeFor, invite, removeMember,
  addDish, removeDish, rateDish, finish, rateOverall, close,
};
