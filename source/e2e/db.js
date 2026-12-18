// Database helpers for the end-to-end tests (E2E_DATABASE_URL, never the dev database)
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..');
const SEED = fs.readFileSync(path.join(ROOT, 'database', 'seed.sql'), 'utf8');

async function withClient(fn) {
  const client = new Client({ connectionString: process.env.E2E_DATABASE_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// Back to the seed data, with sessions cleared
function resetToSeed() {
  return withClient(async (client) => {
    await client.query(`TRUNCATE users, maps, places, entries, friendships, map_members, entry_authors
                        RESTART IDENTITY CASCADE`);
    await client.query('DELETE FROM session').catch(() => {});
    await client.query(SEED);
  });
}

module.exports = { ROOT, withClient, resetToSeed };
