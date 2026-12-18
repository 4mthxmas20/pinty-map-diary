// Builds a large copy of the data for performance tests: the normal seed, then
// database/perf-seed.sql on top. Use a separate database, never production.
// Usage: DATABASE_URL=postgres://…/pinty_perf npm run migrate && \
//        DATABASE_URL=postgres://…/pinty_perf node scripts/perfSeed.js
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (/neon\.tech|vercel/.test(url)) throw new Error('refusing to load test data into a hosted database');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT count(*)::int AS n FROM users WHERE username LIKE 'perf%'");
    if (rows[0].n) throw new Error('perf data already loaded; reset the database first');
    for (const file of ['seed.sql', 'perf-seed.sql']) {
      const started = Date.now();
      await client.query(fs.readFileSync(path.join(__dirname, '..', 'database', file), 'utf8'));
      console.log(`${file}: ${((Date.now() - started) / 1000).toFixed(1)} s`);
    }
    const counts = await client.query(`SELECT
      (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM friendships) AS friendships,
      (SELECT count(*) FROM maps) AS maps, (SELECT count(*) FROM places) AS places,
      (SELECT count(*) FROM places WHERE map_id = 2) AS places_on_map_2,
      (SELECT count(*) FROM entries) AS entries, (SELECT count(*) FROM entry_authors) AS ratings,
      (SELECT count(*) FROM entries WHERE place_id = 1) AS entries_at_place_1,
      (SELECT count(*) FROM diaries) AS diaries`);
    console.log(JSON.stringify(counts.rows[0]));
  } finally {
    await client.end();
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
