// Writes database/schema.sql: the "Up" part of every migration, in order, as
// one readable file. The app itself is built with the migrations
// (npm run migrate); schema.sql is the same schema for reading and for
// setting up a database by hand: psql -f schema.sql && psql -f seed.sql
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'database');
const files = fs.readdirSync(path.join(DIR, 'migrations')).filter((f) => f.endsWith('.sql')).sort();

const parts = files.map((file) => {
  const sql = fs.readFileSync(path.join(DIR, 'migrations', file), 'utf8');
  const up = sql.split(/^-- Down Migration/m)[0].replace(/^-- Up Migration\s*$/m, '').trim();
  return `-- ===== ${file} =====\n${up}\n`;
});

const header = `-- Pinty database schema (PostgreSQL 16+ with PostGIS)
-- Generated from database/migrations by \`npm run db:schema\`; do not edit by hand.
-- The app applies the migrations itself (\`npm run migrate\`); this file is the same
-- schema in one place, e.g. psql "$DATABASE_URL" -f schema.sql -f seed.sql

`;
fs.writeFileSync(path.join(DIR, 'schema.sql'), header + parts.join('\n'));
console.log(`database/schema.sql written from ${files.length} migrations`);
