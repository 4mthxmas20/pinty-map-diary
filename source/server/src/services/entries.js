const { query, withTransaction } = require('../config/db');
const ApiError = require('../utils/ApiError');

// Entries with their authors. Each author's rating is returned only when that
// author is the viewer or one of the viewer's friends. $1 = viewer id.
function entrySql(where, limitParam = null) {
  return `
    WITH circle AS (
      SELECT $1::int AS user_id
      UNION
      SELECT friend_id FROM friend_pairs WHERE user_id = $1
    )
    SELECT e.id, e.place_id AS "placeId", e.visit_date AS "visitDate", e.title, e.body, e.version,
           e.created_at AS "createdAt", e.updated_at AS "updatedAt",
           CASE WHEN cu.id IS NULL THEN NULL
                ELSE json_build_object('id', cu.id, 'username', cu.username, 'displayName', cu.display_name)
           END AS "createdBy",
           COALESCE((
             SELECT json_agg(json_build_object(
                      'id', u.id,
                      'username', u.username,
                      'displayName', u.display_name,
                      'ratingVisible', c.user_id IS NOT NULL,
                      'rating', CASE WHEN c.user_id IS NOT NULL THEN ea.rating END
                    ) ORDER BY ea.added_at, u.id)
             FROM entry_authors ea
             JOIN users u ON u.id = ea.user_id
             LEFT JOIN circle c ON c.user_id = ea.user_id
             WHERE ea.entry_id = e.id
           ), '[]'::json) AS authors,
           -- Dishes from the dining session this entry was saved from (empty
           -- otherwise). Scores and notes follow the same friends-only rule as ratings.
           COALESCE((
             SELECT json_agg(json_build_object(
                      'id', d.id,
                      'name', d.name,
                      'ratings', COALESCE((
                        SELECT json_agg(json_build_object(
                                 'userId', ru.id,
                                 'displayName', ru.display_name,
                                 'ratingVisible', rc.user_id IS NOT NULL,
                                 'rating', CASE WHEN rc.user_id IS NOT NULL THEN dr.rating END,
                                 'note', CASE WHEN rc.user_id IS NOT NULL THEN dr.note END
                               ) ORDER BY ru.id)
                        FROM dish_ratings dr
                        JOIN users ru ON ru.id = dr.user_id
                        LEFT JOIN circle rc ON rc.user_id = dr.user_id
                        WHERE dr.dish_id = d.id
                      ), '[]'::json)
                    ) ORDER BY d.created_at, d.id)
             FROM dining_sessions s
             JOIN dishes d ON d.session_id = s.id
             WHERE s.entry_id = e.id
           ), '[]'::json) AS dishes
    FROM entries e
    LEFT JOIN users cu ON cu.id = e.created_by
    WHERE ${where}
    ORDER BY e.visit_date DESC, e.id DESC${limitParam ? `
    LIMIT $${limitParam}` : ''}`;
}

// Keyset pagination: the cursor is the (visit date, id) of the last entry on the
// previous page, and the next page starts strictly after it in the same order.
// Unlike OFFSET, the database jumps straight there on the index, so page 15 costs
// the same as page 1, and an entry added meanwhile never shifts what comes next.
const encodeCursor = (entry) => Buffer.from(`${entry.visitDate}_${entry.id}`).toString('base64url');
function decodeCursor(cursor) {
  const match = /^(\d{4}-\d{2}-\d{2})_(\d{1,9})$/.exec(Buffer.from(cursor, 'base64url').toString());
  return match ? { visitDate: match[1], id: Number(match[2]) } : null;
}

function decorate(entry, viewerId) {
  const me = entry.authors.find((a) => a.id === viewerId);
  return { ...entry, isAuthor: Boolean(me), myRating: me ? me.rating : null };
}

// One page of a place's entries, newest visit first, and the cursor of the next
// page (null on the last one). One extra row is read to know whether there is more.
async function listForPlace(viewerId, placeId, { limit, cursor = null }) {
  const params = [viewerId, placeId];
  let where = 'e.place_id = $2';
  if (cursor) {
    params.push(cursor.visitDate, cursor.id);
    where += ' AND (e.visit_date, e.id) < ($3::date, $4::int)';
  }
  params.push(limit + 1);
  const { rows } = await query(entrySql(where, params.length), params);
  const page = rows.slice(0, limit).map((row) => decorate(row, viewerId));
  return { entries: page, nextCursor: rows.length > limit ? encodeCursor(page.at(-1)) : null };
}

async function get(viewerId, entryId) {
  const { rows } = await query(entrySql('e.id = $2'), [viewerId, entryId]);
  return rows[0] ? decorate(rows[0], viewerId) : null;
}

async function isAuthor(entryId, userId) {
  const { rowCount } = await query('SELECT 1 FROM entry_authors WHERE entry_id = $1 AND user_id = $2', [entryId, userId]);
  return rowCount > 0;
}

// The entry and its first author are written together, so no entry exists without an author
async function create(userId, placeId, { visitDate, title, body, rating }) {
  const entryId = await withTransaction(async (client) => {
    const { rows: [entry] } = await client.query(
      `INSERT INTO entries (place_id, created_by, visit_date, title, body)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [placeId, userId, visitDate, title, body],
    );
    await client.query(
      'INSERT INTO entry_authors (entry_id, user_id, rating) VALUES ($1, $2, $3)',
      [entry.id, userId, rating ?? null],
    );
    return entry.id;
  });
  return get(userId, entryId);
}

// Optimistic lock: the version check and the write happen in one statement, so no
// other request can slip in between. A stale version produces 412 with the latest copy.
async function update(userId, entryId, expectedVersion, { title, body, visitDate }) {
  const { rowCount } = await query(
    `UPDATE entries
     SET title      = COALESCE($3, title),
         body       = COALESCE($4, body),
         visit_date = COALESCE($5, visit_date),
         version    = version + 1
     WHERE id = $1 AND version = $2`,
    [entryId, expectedVersion, title ?? null, body ?? null, visitDate ?? null],
  );
  const current = await get(userId, entryId);
  if (!current) throw new ApiError(404, 'NOT_FOUND', 'Entry not found');
  if (!rowCount) {
    const err = new ApiError(412, 'VERSION_CONFLICT', 'Someone else saved this entry first');
    err.extra = { current };
    throw err;
  }
  return current;
}

async function remove(entryId) {
  await query('DELETE FROM entries WHERE id = $1', [entryId]);
}

const PAGE_SIZE = 20;

module.exports = { PAGE_SIZE, decodeCursor, listForPlace, get, isAuthor, create, update, remove };
