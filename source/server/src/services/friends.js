const { query } = require('../config/db');
const ApiError = require('../utils/ApiError');
const users = require('./users');

const USER_JSON = `json_build_object('id', u.id, 'username', u.username, 'displayName', u.display_name)`;

async function list(userId) {
  const { rows } = await query(
    `SELECT ${USER_JSON} AS user, f.status, f.created_at AS "createdAt",
            CASE WHEN f.requester_id = $1 THEN 'outgoing' ELSE 'incoming' END AS direction
     FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
     WHERE $1 IN (f.requester_id, f.addressee_id)
     ORDER BY u.display_name`,
    [userId],
  );
  const result = { friends: [], incoming: [], outgoing: [] };
  for (const row of rows) {
    const item = { ...row.user, since: row.createdAt };
    if (row.status === 'accepted') result.friends.push(item);
    else result[row.direction].push(item);
  }
  return result;
}

async function sendRequest(userId, username) {
  const target = await users.findByUsername(username);
  if (!target) throw new ApiError(404, 'NOT_FOUND', 'No user with that username');
  if (target.id === userId) throw new ApiError(400, 'SELF_REQUEST', 'You cannot add yourself as a friend');
  const { rowCount } = await query(
    `SELECT 1 FROM friendships
     WHERE LEAST(requester_id, addressee_id) = LEAST($1::int, $2::int)
       AND GREATEST(requester_id, addressee_id) = GREATEST($1::int, $2::int)`,
    [userId, target.id],
  );
  if (rowCount) throw new ApiError(409, 'CONFLICT', 'You are already friends or a request is pending');
  await query('INSERT INTO friendships (requester_id, addressee_id) VALUES ($1, $2)', [userId, target.id]);
  return target;
}

async function accept(userId, requesterId) {
  const { rowCount } = await query(
    `UPDATE friendships SET status = 'accepted', responded_at = now()
     WHERE requester_id = $1 AND addressee_id = $2 AND status = 'pending'`,
    [requesterId, userId],
  );
  if (!rowCount) throw new ApiError(404, 'NOT_FOUND', 'Friend request not found');
}

// Decline an incoming request or cancel an outgoing one
async function removeRequest(userId, otherId) {
  const { rowCount } = await query(
    `DELETE FROM friendships
     WHERE status = 'pending'
       AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
    [userId, otherId],
  );
  if (!rowCount) throw new ApiError(404, 'NOT_FOUND', 'Friend request not found');
}

// Unfriending does not remove the person from shared maps or co-authored entries
async function unfriend(userId, otherId) {
  const { rowCount } = await query(
    `DELETE FROM friendships
     WHERE status = 'accepted'
       AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
    [userId, otherId],
  );
  if (!rowCount) throw new ApiError(404, 'NOT_FOUND', 'Friend not found');
}

module.exports = { list, sendRequest, accept, removeRequest, unfriend };
