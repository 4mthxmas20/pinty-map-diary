const { query, withTransaction } = require('../config/db');
const ApiError = require('../utils/ApiError');
const { RANK, areFriends, getMapRole } = require('./permissions');

// Inviter must already be an author (checked by the route); the invitee must be
// the inviter's friend and an editor or owner of the entry's map.
async function add(entry, inviterId, userId) {
  if (!(await areFriends(inviterId, userId))) {
    throw new ApiError(403, 'NOT_A_FRIEND', 'You can only invite your friends as co-authors');
  }
  const role = await getMapRole(userId, entry.map_id);
  if (!role || RANK[role] < RANK.editor) {
    throw new ApiError(403, 'NOT_AN_EDITOR', 'Co-authors must be editors of this map');
  }
  await query('INSERT INTO entry_authors (entry_id, user_id) VALUES ($1, $2)', [entry.id, userId]);
}

// Locks the entry's author rows so two concurrent removals cannot both pass the last-author check
async function remove(entryId, userId) {
  await withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT user_id FROM entry_authors WHERE entry_id = $1 FOR UPDATE',
      [entryId],
    );
    if (!rows.some((r) => r.user_id === userId)) throw new ApiError(404, 'NOT_FOUND', 'Author not found');
    if (rows.length === 1) {
      throw new ApiError(409, 'LAST_AUTHOR', 'An entry needs at least one author; delete the entry instead');
    }
    await client.query('DELETE FROM entry_authors WHERE entry_id = $1 AND user_id = $2', [entryId, userId]);
  });
}

// Ratings live on the author row and never bump the entry's version
async function setRating(entryId, userId, rating) {
  const { rowCount } = await query(
    'UPDATE entry_authors SET rating = $3 WHERE entry_id = $1 AND user_id = $2',
    [entryId, userId, rating],
  );
  if (!rowCount) throw new ApiError(403, 'NOT_AN_AUTHOR', 'Only co-authors can rate this entry');
}

module.exports = { add, remove, setRating };
