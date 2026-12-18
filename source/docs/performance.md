# Performance

How fast Pinty answers, how that was measured, and what was changed to make it
faster. Every number here comes from a script in this repository and a result
file in [`docs/perf/`](perf/), so it can be checked and repeated.

**Summary.** The heaviest request, a map of 2,009 places with the viewer's
friends-only and public averages, went from **1,173 ms to 146 ms** (p50, 8×
faster). At 50 concurrent clients the server went from **12 to 97 requests a
second**, with p95 latency down from 7.8 s to 0.84 s and no errors. The front
end went from 31 JavaScript and CSS requests to 2, and a page's code shrank by
45% after compression. One page of a busy place's entries now takes 6 ms
instead of 23 ms and is 10 KB instead of 151 KB.

## 1. Method

| | |
| --- | --- |
| Data set | `npm run perf:seed` (`scripts/perfSeed.js`, refuses hosted databases): 2,004 users, ~16,000 friendships, 202 maps, 12,010 places (2,009 on the measured map), 70,328 entries, 115,347 ratings, 20,002 diaries. The busiest place has 302 entries. The viewer (alice) has 152 friends who rated 78,000 (place, person) pairs on that map, which is far more than a real user; it is a stress test. |
| Machine | 4 vCPU Xeon 2.1 GHz, 15 GB RAM, Node 22, PostgreSQL 16.15 + PostGIS 3.4, default settings (`shared_buffers` 128 MB, `work_mem` 4 MB), JIT off, server and client on the same machine. |
| API timing | `npm run perf` (`scripts/perf.js`): each endpoint 30 times after one warm-up; p50 / p95 / p99 of the full round trip. The **Server-Timing** header on every API response splits that into server time and database time, and counts queries. |
| Load | The same script, N clients looping over the read endpoints for 15 s each (N = 1, 10, 50). |
| Scaling | Map places in a square of growing size (±0.25 km to ±9 km), to see how time grows with the number of places. |
| Pages | `npm run perf:pages` (`scripts/perfPages.js`): cold loads in Chromium (fresh context, empty cache), median of 3, unthrottled and with `--network slow4g` (150 ms round trip, 1.6 Mbit/s, as Lighthouse emulates a phone). |
| Queries | `EXPLAIN (ANALYZE, BUFFERS)` and `pg_stat_statements` to find where time goes before changing anything. |

Repeat: `npm run perf:seed`, start the server on that database, then
`BASE_URL=http://localhost:3000 npm run perf -- --scaling --out result.json`.

Run-to-run noise is about ±10% (compare the "before" columns of different
steps), so only larger differences are claimed below.

## 2. Results, step by step

The four result files are [`1-original.json`](perf/1-original.json) (before any
change), [`2-sql-rewrite.json`](perf/2-sql-rewrite.json),
[`3-cache-bundle-pages.json`](perf/3-cache-bundle-pages.json) and
[`4-stored-averages.json`](perf/4-stored-averages.json).

| p50, ms | Original | SQL rewrite | + cache, bundle, pages | + stored averages |
| --- | --: | --: | --: | --: |
| Map places, all 2,009 | 1,172.6 | 691.5 | 642.5 | **145.5** |
| Map places, nearest first | 1,111.7 | 646.9 | 638.9 | **112.6** |
| Map places in view (~2 km box) | 397.3 | 23.5 | 26.7 | **16.4** |
| Place detail (both averages) | 22.7 | 7.4 | 9.9 | **6.2** |
| Busiest place's entries | 31.1 (all 302) | 22.5 (all 302) | **6.1** (first 20) | 7.4 (first 20) |
| Diaries at a place | 10.0 | 7.5 | 7.2 | 9.6 |
| Home page maps | 4.3 | 3.5 | 3.4 | 4.9 |
| Login (bcrypt, cost 12) | ~300 | ~300 | ~280 | ~310 |

| Load (50 clients) | Original | SQL rewrite | + cache, bundle, pages | + stored averages |
| --- | --: | --: | --: | --: |
| Requests / s | 12.0 | 23.0 | 22.1 | **96.6** |
| p95, ms | 7,819.7 | 4,110.5 | 4,114.6 | **837.3** |
| Errors | 0 | 0 | 0 | 0 |

### 2.1 SQL rewrite (v1.2.6, PR #26)

`EXPLAIN ANALYZE` showed the map query joining every place to every rating
and grouping at the end, plus a public-average join on `osm_id = … OR (same
name AND within 50 m)`, which no index can serve.

- Filter first: the places a request asks for (`target`) are chosen before
  anything is joined, so a bounding box only pays for the places in it
  (397 → 24 ms).
- Each figure (friends' average, public average, entry and diary counts) is
  reduced to one row per place in its own CTE, then joined once.
- The `OR` became a `UNION` of two joins, each with its own index.
- An index for friendships looked up by the addressee; JIT off (compiling the
  plan cost more than running it).
- A test fails if the number of queries per request grows with the number of
  places (no N+1).

### 2.2 HTTP caching of API responses

API responses were sent as `Cache-Control: public, max-age=0, must-revalidate`
(the host's default), which allows a shared cache to keep personal data. They
are now `private, no-cache`: no CDN or proxy may store them, and the browser
must ask before reusing its copy. Express answers with **304 Not Modified**
when the ETag still matches.

| Full map (2,009 places) | Body | p50 |
| --- | --: | --: |
| First load (200) | 589.6 KB | 642.5 ms |
| Revalidated, unchanged (304) | **0 KB** | 606.1 ms |

The 304 saves the transfer (590 KB, about 3 s on slow 4G), not the server
work, because the ETag is a hash of the body. With the stored averages below
the same revalidation takes 121 ms. Tests: `server/tests/caching.test.js`
(private header, 304 with an empty body, a new ETag after a change, a
different ETag for a different user).

Measuring this found a trap: Node's `fetch()` adds `Cache-Control: no-cache`
to any request with `If-None-Match` (the Fetch standard requires it), and the
server then rightly ignores the ETag. Browsers revalidating their own cache do
not send it, so `perf.js` times revalidation with the plain `http` module.

### 2.3 Minified bundle (esbuild)

`npm run build` (`scripts/buildStatic.js`) now bundles the 28 ES modules into
one `app.js` and the three stylesheets into one `app.css`, both minified,
under a content-hashed folder cached for a year. `client/` stays readable for
development. The end-to-end suite in CI runs against the bundle
(`STATIC_DIR=dist`), so what is tested is what is deployed.

| | Before | After |
| --- | --: | --: |
| JS + CSS requests | 31 | **2** |
| JavaScript, raw / Brotli | 130.9 KB / 40.4 KB | 74.8 KB / **21.6 KB** |
| CSS, raw / Brotli | 36.7 KB / 8.4 KB | 29.0 KB / **5.6 KB** |

Cold load of the login page (median of 3, [`pages-*.json`](perf/)):

| | Before | After |
| --- | --: | --: |
| Requests | 36 | 7 |
| First paint, slow 4G | 1,116 ms | **784 ms** |
| DOM ready, slow 4G | 1,945 ms | **1,140 ms** |
| Page ready, slow 4G | 2,154 ms | **1,347 ms** (−37%) |
| Page ready, unthrottled | 412 ms | 391 ms |

On a fast connection the difference is small, because the HTTP/2 connection
and `modulepreload` already fetched the modules in parallel. On a slow
connection each round trip and each byte counts.

### 2.4 Keyset pagination of entries

`GET /api/places/:id/entries` returns 20 entries (up to 100 with `?limit`) and
a `nextCursor`. The next page starts strictly after the last
`(visit_date, id)`, on a new index `(place_id, visit_date DESC, id DESC)`, so
the database jumps straight to it: page 15 costs the same as page 1, and an
entry added meanwhile never shifts or repeats what comes next (as `OFFSET`
would). The place page shows a "Show older entries" button.

| Busiest place (302 entries) | Before | After |
| --- | --: | --: |
| Response | all 302 | first 20 + cursor |
| p50 | 22.8 ms | **5.6 ms** |
| Body | 151.2 KB | **10.0 KB** |
| Place page ready, slow 4G | 3,467 ms | **2,471 ms** |

Tests: `server/tests/pagination.test.js` (pages of 1, 7, 20, 45 and 100 cover
every entry once and in order; a new entry does not shift the next page; bad
cursors and limits are 400; the plan uses the index with no sort) and
`e2e/pagination.spec.js` (clicking through 32 entries in the browser).

### 2.5 Stored averages, kept by triggers

After 2.1, `EXPLAIN ANALYZE` of the full map (886 ms) showed where the time
went: the public average 370 ms, the diary count 294 ms, the friends' average
177 ms.

- **`place_ratings`**: one row per (place, person) with the sum and count of
  that person's ratings there. Triggers on `entry_authors` and `entries` keep
  it exact on every insert, edit, delete and cascade, in the same transaction.
  The friends' average now reads one row per friend who rated a place instead
  of joining entries to author ratings.
- **`place_public`**: each place's public average. It does not depend on who
  is looking, so it is stored. A change to a rating, a place (name, position,
  OpenStreetMap id) or someone's sharing choice recomputes the average of every
  twin of that spot. Each recompute first takes a per-place advisory lock (in
  id order, so two writers cannot deadlock), so two people rating the same spot
  at once still leave the right figure.
- **Diary count**: the visibility rule `diary_visible_to()` is a SQL function
  with subqueries, which PostgreSQL runs row by row. Written out in the query,
  each `IN (...)` list is built once: 245 ms → 20 ms for 13,000 diaries.

| Full map, by part (EXPLAIN ANALYZE) | Before | After |
| --- | --: | --: |
| Public average | 370 ms | ~0 (one indexed join) |
| Diary count | 294 ms | 11 ms |
| Friends' average | 177 ms | 80 ms |
| Whole query | 886 ms | **125 ms** |

How time grows with the number of places, p50 ([`3-…`](perf/3-cache-bundle-pages.json)
→ [`4-…`](perf/4-stored-averages.json)):

| Area (± km) | Places | Before | After |
| --: | --: | --: | --: |
| 0.25 | 5 | 7.4 | 6.2 |
| 1 | 32 | 18.2 | 14.0 |
| 2 | 125 | 57.8 | 29.2 |
| 3 | 299 | 129.0 | 40.2 |
| 4 | 526 | 233.5 | 65.6 |
| 6 | 1,127 | 433.4 | 96.4 |
| 9 | 2,009 | 736.9 | 133.2 |

About 0.06 ms per place instead of 0.36 ms.

**What writes pay.** Each rating change runs the triggers: 0.70 ms instead of
0.025 ms ([`write-cost.sql`](perf/write-cost.sql), 2,000 random rating changes,
rolled back). Each full-map read saves about 500 ms, and reads far outnumber
rating changes, so the trade is worth it.

**Correctness.** Stored figures are only useful if they are right.
`server/tests/aggregates.test.js` compares both tables with a from-scratch
computation after: every kind of rating change; deleting an entry, a place and
a user (cascades); moving an entry; the same changes through the API; 400
random changes (ratings, new twin places, renames, moves, sharing on and off,
deletes) checked every 50 steps; and two transactions rating the same spot at
the same time. It also checks the written-out diary rule against
`diary_visible_to()` for every diary and viewer. On the 12,010-place data set,
all 12,005 stored public averages equal the from-scratch ones.

### 2.6 Re-run on one machine (18 Dec 2026)

The tables in §2 were measured step by step on one machine. For the video, the
original version (v1.2.5, commit `36bad70`, with its index and JIT setting)
and v1.3.0 were run again on a newer machine against the same stress data set,
one after the other. Absolute times are lower than in §2, the ratios similar:

| p50 | v1.2.5 | v1.3.0 |
| --- | --: | --: |
| Map places, all 2,009 | 613.4 ms | **86.1 ms** |
| Map places in view (~2 km) | 278.2 ms | **11.3 ms** |
| Busiest place's entries | 17.6 ms, 151.2 KB | **7.3 ms, 10 KB** |
| 50 clients | 18.8 req/s, p95 4,782 ms | **148.2 req/s, p95 568 ms** |
| Login page, slow 4G | 36 requests, 2,139 ms | **7 requests, 1,356 ms** |
| Place page, slow 4G | 3,849 ms | **2,475 ms** |
| `EXPLAIN ANALYZE`, full map | 660 ms | **94 ms** |
| Rating change, with / without triggers | | 0.444 / 0.018 ms |

A from-scratch recomputation ([`check-aggregates.sql`](perf/check-aggregates.sql))
found 0 differences in 88,249 `place_ratings` and 12,005 `place_public` rows.
Files: [`rerun-v1.2.5.json`](perf/rerun-v1.2.5.json), [`rerun-v1.3.0.json`](perf/rerun-v1.3.0.json),
[`rerun-pages-v1.2.5-slow4g.json`](perf/rerun-pages-v1.2.5-slow4g.json),
[`rerun-pages-v1.3.0-slow4g.json`](perf/rerun-pages-v1.3.0-slow4g.json).

## 3. What is left

- **Friends' average** (80 ms of the 125 ms) depends on the viewer, so it cannot be stored per place. It is fast for a real circle of friends; it is slow here because 152 friends rated 78,000 places.
- **Entry counts** (20 ms) could be stored the same way.
- **The map loads all places** (done after v1.3.0). `GET /maps/:id/places?limit=500` sends at most 500 places; over that it adds `truncated`, `total` and the GeoJSON `bbox` of the whole map. The client fits the map to that box and, from the first pan or zoom, loads only the area in view plus a quarter-screen margin (`?bbox=…&limit=500`), keeping only the latest response. Maps up to 500 places load exactly as before. On the 2,009-place map (p50 of 21, this machine, uncompressed): full map 86.8 ms, 590 KB → open 45.7 ms, 147 KB → street level 20.1 ms, 44 KB.
- **Cold starts** (done after v1.3.0). On the free plans the function and the Neon database sleep when idle; the first `/api/health` took 1.92 s (server 798 ms) against 0.36 s warm, from a US machine. `.github/workflows/keep-warm.yml` asks `/api/health` every 4 minutes on weekdays, 09:00–19:00 HKT, in the public repository (free Actions minutes). That is about 55 of the 100 compute-unit hours Neon's free plan gives per month, so it cannot run around the clock.
- **Region** (done in v1.3.0). Production ran in Cleveland (`cle1`, Neon `us-east-2`), about 200 ms from Hong Kong per round trip, more than any of the above. The function and the database moved to Singapore together (`sin1`, Neon `ap-southeast-1`); see §4 and §5.

## 4. Production

Measured on https://pinty-pied.vercel.app (`npm run perf -- --runs 20 --load 0`,
small seed data: 9 places on the map) from a cloud machine in the **US**, so
the client round trip is long in both cases; the server and database times
from `Server-Timing` are what moved. Result files: [`prod-v1.2.5-cle1.json`](perf/prod-v1.2.5-cle1.json)
and [`prod-v1.3.0-sin1.json`](perf/prod-v1.3.0-sin1.json).

| p50, ms | v1.2.5, Cleveland + Ohio (round trip from the US) | v1.3.0, Singapore (round trip from the US) | v1.3.0 server | v1.3.0 database |
| --- | --: | --: | --: | --: |
| Health check (1 query) | 78.5 | 289.2 | 2.0 | 1.6 |
| Home page maps | 82.0 | 290.1 | 4.9 | 3.8 |
| Map places with both averages | 85.0 | 289.4 | 7.8 | 6.2 |
| Place entries, first page | 86.1 | 292.2 | 8.3 | 6.8 |
| Versioned entry update | 91.2 | 300.2 | 12.0 | 10.2 |

- The server needs **2–12 ms** per request in Singapore; the rest of each
  figure above is the distance between the measuring machine and the server.
  From Hong Kong that distance is now a round trip to Singapore instead of to
  Ohio.
- **The function and the database must move together.** For a few hours the
  function ran in Singapore while `DATABASE_URL` still pointed to Ohio (the
  variable had been changed, but the running deployment kept its old value
  until a redeploy). Every query then took **205–217 ms**
  (`db;dur=217.1;desc="1 query"`), and a page with four queries spent almost
  a second in the database. `Server-Timing` made this visible immediately.
- **Neon's import creates a new branch.** The copied data first landed in a
  branch named `import-…`, not in the production branch the app uses, so
  logins failed until the production branch was restored from it. Checking
  `select count(*) from users` on the branch the app uses, and logging in as a
  seed user, is now part of the move (§5, step 5).

## 5. Moving to Singapore (how it was done, 17 Dec 2026)

Vercel functions and the Neon database must move together: a function in
Singapore talking to a database in Ohio would be slower than today.

1. **Neon:** create a new project in *AWS Asia Pacific (Singapore)*
   (`ap-southeast-1`) with PostgreSQL 16, and enable PostGIS
   (`CREATE EXTENSION postgis;`).
2. **Copy the data:** `pg_dump --no-owner --no-acl "$OLD_DIRECT_URL" > pinty.sql`
   then `psql "$NEW_DIRECT_URL" -f pinty.sql` (use the direct, non-pooled
   connection strings). Check the counts of `users`, `places` and `entries`
   match.
3. **Vercel:** in the project's environment variables, set `DATABASE_URL`
   (pooled) and `DATABASE_URL_UNPOOLED` (direct) to the new project's
   strings, for Production (and a Neon branch of the new project for Preview).
   If the Neon integration manages these variables, reconnect it to the new
   project instead.
4. **Function region:** change `"regions": ["cle1"]` to `["sin1"]` in
   `source/vercel.json`, through a pull request, and release it. The new
   connection strings only take effect on the next deploy, so the release
   switches the region and the database at the same moment.
5. **Check:** `/api/health` (its `Server-Timing` database time should be a
   few milliseconds, not ~200), a login as a seed user (if it fails, the data is
   in another branch: Neon's import creates an `import-…` branch; restore the
   production branch from it), `npm run smoke` against production, and
   `npm run perf -- --load 0` to compare with §4. Keep the old Neon project
   for a week as a fallback, then delete it.
