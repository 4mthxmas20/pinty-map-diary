// Rebuilds the e2e database from the migrations before the run
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT, withClient } = require('./db');

module.exports = async function globalSetup() {
  await withClient((client) => client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'));
  execFileSync(process.execPath, [
    path.join(ROOT, 'node_modules', 'node-pg-migrate', 'bin', 'node-pg-migrate.js'),
    'up', '-m', 'database/migrations', '--migration-file-language', 'sql', '--no-verbose',
    '--database-url-var', 'E2E_DATABASE_URL',
  ], { cwd: ROOT, env: process.env, stdio: 'pipe' });
};
