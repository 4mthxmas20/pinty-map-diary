const bcrypt = require('bcrypt');
const request = require('supertest');
const app = require('../src/app');
const { pool, query } = require('../src/config/db');

const PASSWORD = 'Password123!';
// A low cost factor keeps tests fast; login still runs a real bcrypt comparison
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

async function resetDb() {
  await query(`TRUNCATE users, maps, places, entries, friendships, map_members, entry_authors
               RESTART IDENTITY CASCADE`);
  await query('DELETE FROM session').catch(() => {});
}

async function createUser(username) {
  const { rows } = await query(
    `INSERT INTO users (username, email, display_name, password_hash)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [username, `${username}@example.com`, username[0].toUpperCase() + username.slice(1), PASSWORD_HASH],
  );
  return rows[0].id;
}

async function createUsers(...names) {
  const ids = {};
  for (const name of names) ids[name] = await createUser(name);
  return ids;
}

async function befriend(a, b) {
  await query(
    `INSERT INTO friendships (requester_id, addressee_id, status, responded_at)
     VALUES ($1, $2, 'accepted', now())`,
    [a, b],
  );
}

async function createMap(ownerId, { title = 'Test map', visibility = 'shared' } = {}) {
  const { rows } = await query(
    'INSERT INTO maps (owner_id, title, visibility) VALUES ($1, $2, $3) RETURNING id',
    [ownerId, title, visibility],
  );
  return rows[0].id;
}

async function addMember(mapId, userId, role) {
  await query('INSERT INTO map_members (map_id, user_id, role) VALUES ($1, $2, $3)', [mapId, userId, role]);
}

async function createPlace(mapId, userId, name = 'Test place') {
  const { rows } = await query(
    `INSERT INTO places (map_id, created_by, name, category, geom)
     VALUES ($1, $2, $3, 'food', ST_SetSRID(ST_MakePoint(114.18, 22.30), 4326)) RETURNING id`,
    [mapId, userId, name],
  );
  return rows[0].id;
}

// Inserts an entry; authors is a list of [userId, rating]
async function createEntry(placeId, creatorId, authors = [[creatorId, null]], body = 'Original text') {
  const { rows } = await query(
    `INSERT INTO entries (place_id, created_by, visit_date, title, body)
     VALUES ($1, $2, CURRENT_DATE, 'Visit', $3) RETURNING id`,
    [placeId, creatorId, body],
  );
  for (const [userId, rating] of authors) {
    await query('INSERT INTO entry_authors (entry_id, user_id, rating) VALUES ($1, $2, $3)', [rows[0].id, userId, rating]);
  }
  return rows[0].id;
}

// An agent keeps the session cookie between requests
async function loginAs(username) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
  return agent;
}

module.exports = {
  app, pool, query, request, PASSWORD,
  resetDb, createUser, createUsers, befriend, createMap, addMember, createPlace, createEntry, loginAs,
};
