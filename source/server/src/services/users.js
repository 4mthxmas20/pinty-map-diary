const bcrypt = require('bcrypt');
const { query } = require('../config/db');

const BCRYPT_ROUNDS = 12;
// Compared against when the username is unknown, so response timing does not reveal which usernames exist.
// Precomputed (cost 12, same as real hashes) so a serverless cold start does not spend ~250 ms hashing.
const DUMMY_HASH = '$2b$12$iwioXDkbVSOGOXITh7N95u8Ly4zhmlfcqEYmfX4vaAW1NuxTX3Ioy';
const PUBLIC_COLUMNS = `id, username, email, display_name AS "displayName", created_at AS "createdAt",
  share_ratings AS "shareRatings", rating_scope AS "ratingScope"`;

async function createUser({ username, email, password, displayName }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const { rows } = await query(
    `INSERT INTO users (username, email, display_name, password_hash)
     VALUES ($1, $2, $3, $4)
     RETURNING ${PUBLIC_COLUMNS}`,
    [username, email, displayName, passwordHash],
  );
  return rows[0];
}

async function findById(id) {
  const { rows } = await query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function findByUsername(username) {
  const { rows } = await query('SELECT id, username, display_name AS "displayName" FROM users WHERE username = $1', [username]);
  return rows[0] || null;
}

// Returns the user only if the password matches; unknown user and wrong password look the same
async function verifyCredentials(username, password) {
  const { rows } = await query(`SELECT ${PUBLIC_COLUMNS}, password_hash FROM users WHERE username = $1`, [username]);
  const user = rows[0];
  // Google-only accounts have no password and cannot log in this way
  if (!user || !user.password_hash) {
    await bcrypt.compare(password, DUMMY_HASH);
    return null;
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return null;
  delete user.password_hash;
  return user;
}

async function findByGoogleSub(sub) {
  const { rows } = await query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE google_sub = $1`, [sub]);
  return rows[0] || null;
}

async function emailTaken(email) {
  const { rowCount } = await query('SELECT 1 FROM users WHERE email = $1', [email]);
  return rowCount > 0;
}

async function createGoogleUser({ username, email, displayName, googleSub }) {
  const { rows } = await query(
    `INSERT INTO users (username, email, display_name, google_sub)
     VALUES ($1, $2, $3, $4)
     RETURNING ${PUBLIC_COLUMNS}`,
    [username, email, displayName, googleSub],
  );
  return rows[0];
}

// Partial update of the user's own preferences; returns the updated user
async function updatePreferences(id, { shareRatings, ratingScope }) {
  const { rows } = await query(
    `UPDATE users
     SET share_ratings = COALESCE($2, share_ratings),
         rating_scope  = COALESCE($3, rating_scope)
     WHERE id = $1
     RETURNING ${PUBLIC_COLUMNS}`,
    [id, shareRatings ?? null, ratingScope ?? null],
  );
  return rows[0] || null;
}

module.exports = {
  updatePreferences,
  createUser, findById, findByUsername, verifyCredentials, findByGoogleSub, emailTaken, createGoogleUser,
};
