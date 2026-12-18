const { Pool, types } = require('pg');
const env = require('./env');
const { startQuery } = require('../middlewares/serverTiming');

// Return DATE columns as 'YYYY-MM-DD' strings instead of local-midnight Date objects
types.setTypeParser(1082, (value) => value);

const pool = new Pool({
  connectionString: env.databaseUrl,
  // Neon requires TLS; keep the pool small to stay within the free plan's connection limit
  ssl: env.isProduction ? { rejectUnauthorized: true } : undefined,
  max: env.isProduction ? 5 : 10,
});

// Time every query for the Server-Timing header. pool.query() goes through a
// client's query(), so wrapping clients counts each query exactly once.
pool.on('connect', (client) => {
  const original = client.query;
  client.query = function timedQuery(...args) {
    const done = startQuery();
    const last = args[args.length - 1];
    if (typeof last === 'function') {
      args[args.length - 1] = function timedCallback(...cbArgs) { done(); return last.apply(this, cbArgs); };
      return original.apply(this, args);
    }
    const result = original.apply(this, args);
    if (result && typeof result.then === 'function') result.then(done, done);
    return result;
  };
});

const query = (text, params) => pool.query(text, params);

// Run fn(client) inside BEGIN/COMMIT on a single client, rolling back on error
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };
