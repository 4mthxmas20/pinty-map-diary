const { query } = require('../config/db');
const ApiError = require('../utils/ApiError');
const { areFriends } = require('./permissions');

// The owner first, then members by role and name
async function list(mapId) {
  const { rows } = await query(
    `SELECT * FROM (
       SELECT u.id, u.username, u.display_name AS "displayName", 'owner' AS role, m.created_at AS "addedAt"
       FROM maps m JOIN users u ON u.id = m.owner_id
       WHERE m.id = $1
       UNION ALL
       SELECT u.id, u.username, u.display_name, mm.role, mm.added_at
       FROM map_members mm JOIN users u ON u.id = mm.user_id
       WHERE mm.map_id = $1
     ) people
     ORDER BY role = 'owner' DESC, role, "displayName"`,
    [mapId],
  );
  return rows;
}

async function getMember(mapId, userId) {
  const { rows } = await query(
    `SELECT u.id, u.username, u.display_name AS "displayName", mm.role, mm.added_at AS "addedAt"
     FROM map_members mm JOIN users u ON u.id = mm.user_id
     WHERE mm.map_id = $1 AND mm.user_id = $2`,
    [mapId, userId],
  );
  return rows[0] || null;
}

async function add(mapId, ownerId, userId, role) {
  const { rows: [map] } = await query('SELECT visibility FROM maps WHERE id = $1', [mapId]);
  if (map.visibility !== 'shared') {
    throw new ApiError(403, 'PRIVATE_MAP', 'Make the map shared before inviting members');
  }
  if (userId === ownerId) throw new ApiError(400, 'ALREADY_OWNER', 'You already own this map');
  if (!(await areFriends(ownerId, userId))) {
    throw new ApiError(403, 'NOT_A_FRIEND', 'Only friends can be invited to a map');
  }
  await query('INSERT INTO map_members (map_id, user_id, role) VALUES ($1, $2, $3)', [mapId, userId, role]);
  return getMember(mapId, userId);
}

async function updateRole(mapId, userId, role) {
  const { rowCount } = await query('UPDATE map_members SET role = $3 WHERE map_id = $1 AND user_id = $2', [mapId, userId, role]);
  if (!rowCount) throw new ApiError(404, 'NOT_FOUND', 'Member not found');
  return getMember(mapId, userId);
}

async function remove(mapId, userId) {
  const { rowCount } = await query('DELETE FROM map_members WHERE map_id = $1 AND user_id = $2', [mapId, userId]);
  if (!rowCount) throw new ApiError(404, 'NOT_FOUND', 'Member not found');
}

module.exports = { list, add, updateRole, remove };
