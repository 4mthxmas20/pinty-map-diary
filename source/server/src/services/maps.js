const { query } = require('../config/db');

const MAP_COLUMNS = `
  m.id, m.title, m.description, m.visibility, m.color, m.icon,
  m.created_at AS "createdAt", m.updated_at AS "updatedAt",
  json_build_object('id', o.id, 'username', o.username, 'displayName', o.display_name) AS owner,
  CASE WHEN m.owner_id = $1 THEN 'owner' ELSE mm.role END AS "myRole",
  (SELECT COUNT(*)::int FROM places p WHERE p.map_id = m.id) AS "placeCount",
  (SELECT COUNT(*)::int FROM map_members x WHERE x.map_id = m.id) AS "memberCount"`;

const MAP_FROM = `
  FROM maps m
  JOIN users o ON o.id = m.owner_id
  LEFT JOIN map_members mm ON mm.map_id = m.id AND mm.user_id = $1`;

const EDITABLE = { title: 'title', description: 'description', visibility: 'visibility', color: 'color', icon: 'icon' };

// Maps I own, plus shared maps I am a member of
async function listForUser(userId) {
  const { rows } = await query(
    `SELECT ${MAP_COLUMNS} ${MAP_FROM}
     WHERE m.owner_id = $1 OR (mm.user_id IS NOT NULL AND m.visibility = 'shared')
     ORDER BY m.updated_at DESC, m.id DESC`,
    [userId],
  );
  return rows;
}

async function get(userId, mapId) {
  const { rows } = await query(`SELECT ${MAP_COLUMNS} ${MAP_FROM} WHERE m.id = $2`, [userId, mapId]);
  return rows[0] || null;
}

async function create(userId, { title, description = '', visibility = 'private', color = '#E4572E', icon = 'pin' }) {
  const { rows } = await query(
    `INSERT INTO maps (owner_id, title, description, visibility, color, icon)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, title, description, visibility, color, icon],
  );
  return get(userId, rows[0].id);
}

async function update(userId, mapId, fields) {
  const sets = [];
  const params = [mapId];
  for (const [key, column] of Object.entries(EDITABLE)) {
    if (fields[key] !== undefined) {
      params.push(fields[key]);
      sets.push(`${column} = $${params.length}`);
    }
  }
  if (sets.length) await query(`UPDATE maps SET ${sets.join(', ')} WHERE id = $1`, params);
  return get(userId, mapId);
}

async function remove(mapId) {
  await query('DELETE FROM maps WHERE id = $1', [mapId]);
}

module.exports = { listForUser, get, create, update, remove };
