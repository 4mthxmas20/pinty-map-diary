// Server-Timing header on every API response: how long the server spent on the
// request in total (app) and waiting for PostgreSQL (db), so a browser's
// DevTools, or scripts/perf.js, can separate server time from network time.
//   Server-Timing: db;dur=3.1;desc="2 queries", app;dur=5.4
const { AsyncLocalStorage } = require('async_hooks');
const { performance } = require('perf_hooks');

const storage = new AsyncLocalStorage();

// Called by config/db.js when a query starts. It returns the function to call
// when the query ends: pg runs callbacks outside the request's async context,
// so the request's timer is looked up now, not at the end.
function startQuery() {
  const store = storage.getStore();
  if (!store) return () => {};
  const start = performance.now();
  return () => { store.db += performance.now() - start; store.queries += 1; };
}

function serverTiming(req, res, next) {
  const store = { start: performance.now(), db: 0, queries: 0 };
  const { writeHead } = res;
  res.writeHead = function timedWriteHead(...args) {
    if (!res.headersSent) {
      const app = performance.now() - store.start;
      res.setHeader('Server-Timing',
        `db;dur=${store.db.toFixed(1)};desc="${store.queries} ${store.queries === 1 ? 'query' : 'queries'}", app;dur=${app.toFixed(1)}`);
    }
    return writeHead.apply(this, args);
  };
  storage.run(store, next);
}

module.exports = { serverTiming, startQuery };
