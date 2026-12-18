// Rebuilds the test database from the migrations once per `npm test` run
const path = require('path');
const { execFileSync } = require('child_process');
const { Client } = require('pg');
const { testDatabaseUrl } = require('./testDatabase');

const ROOT = path.join(__dirname, '..', '..');

async function withClient(connectionString, fn) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// Creates a Stryker worker's database on first use
async function ensureDatabase(url) {
  const name = new URL(url).pathname.slice(1);
  await withClient(process.env.TEST_DATABASE_URL, async (client) => {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) await client.query(`CREATE DATABASE "${name.replace(/"/g, '')}"`);
  });
}

module.exports = async function globalSetup() {
  require('dotenv').config({ quiet: true });
  process.env.NODE_ENV = 'test';
  const url = testDatabaseUrl();
  const isStryker = process.env.STRYKER_MUTATOR_WORKER !== undefined;

  if (isStryker) {
    await ensureDatabase(url);
    // Stryker runs the suite once per mutant; rebuild the schema only the first time
    const migrated = await withClient(url, async (client) =>
      (await client.query("SELECT to_regclass('public.pgmigrations') AS t")).rows[0].t !== null);
    if (migrated) return;
  }

  await withClient(url, (client) => client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'));
  execFileSync(process.execPath, [
    path.join(ROOT, 'node_modules', 'node-pg-migrate', 'bin', 'node-pg-migrate.js'),
    'up', '-m', 'database/migrations', '--migration-file-language', 'sql', '--no-verbose',
  ], { cwd: ROOT, env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
};
