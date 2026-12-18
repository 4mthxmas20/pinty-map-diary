const { query } = require('../config/db');

const RANK = { viewer: 1, editor: 2, owner: 3 };

// The caller's role on a map: 'owner' | 'editor' | 'viewer' | null (no access).
// Members lose access while a map is private; only the owner can see it then.
async function getMapRole(userId, mapId) {
  const { rows } = await query(
    `SELECT CASE
              WHEN m.owner_id = $1        THEN 'owner'
              WHEN m.visibility = 'shared' THEN mm.role
            END AS role
     FROM maps m
     LEFT JOIN map_members mm ON mm.map_id = m.id AND mm.user_id = $1
     WHERE m.id = $2`,
    [userId, mapId],
  );
  return rows[0]?.role ?? null;
}

async function areFriends(a, b) {
  const { rowCount } = await query('SELECT 1 FROM friend_pairs WHERE user_id = $1 AND friend_id = $2', [a, b]);
  return rowCount > 0;
}

module.exports = { RANK, getMapRole, areFriends };
