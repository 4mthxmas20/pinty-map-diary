# Q&A preparation

Likely questions, short answers, and where to point in the code. Paths are relative to `source/`.

## Architecture and design

**Why no front-end framework?**
The course stack is HTML, CSS and JavaScript, and without a framework every line can be explained. Each view is a module with `render(app, params)` and `destroy()`. The router in `client/js/main.js` calls `destroy()` before switching views, which stops timers and live connections and frees the map's WebGL context.

**How does a request flow through the server?**
Route → validation (`server/src/validations/*`, express-validator, 400 with per-field details) → `requireAuth` → a loader that finds the map the request touches → `requireMapRole(min)` (`server/src/middlewares/loadMapRole.js:48`) → thin controller → service with parameterised SQL → JSON. `errorHandler.js` turns every error into `{ error: { code, message, details } }`.

**Where are permissions decided?**
In one place: `getMapRole` (`server/src/services/permissions.js:7`). It runs one SQL `CASE`: the owner, otherwise the member's role, but only while the map is shared. No role → 404 (the map's existence is not revealed), role too low → 403. `server/tests/permissionMatrix.test.js` checks every protected endpoint for every role.

**Why PostGIS rather than storing lat/lng numbers?**
Spatial index (GiST) for viewport queries (`&&` with `ST_MakeEnvelope`), real distances in metres with `geography` and `ST_DWithin`/`ST_Distance` for "nearest first", and `ST_AsGeoJSON` to send GeoJSON straight to MapLibre (`server/src/services/places.js`).

## The interesting SQL

**How is the friends-only average computed?** (`server/src/services/places.js`)
For each place, take each person's average over their entries there, then average those, counting only the viewer and accepted friends (the `friend_pairs` view). Averaging per person first means one person who wrote ten entries counts once.

**And the public average?** (`places.js:38`, `public_pp`)
Same per-person method, but across every map's copy of the same real place: the same OpenStreetMap id, or the same name within 50 m. Users who turned off "share my ratings" are excluded, and the average is shown only from 3 raters, so no single stranger's score can be worked out. Individual scores never leave the database.

**What stops two people overwriting each other?** (`server/src/services/entries.js:107`, `controllers/entries.js:31`)
Optimistic locking. `GET` sends `ETag: "v3"`, and `PATCH` must send `If-Match` (428 if missing). The update is `... WHERE id = $1 AND version = $2`, so the check and the write are atomic. Zero rows → 412 with the current entry, and the client (`client/js/views/placeTimeline.js:411`) shows both versions side by side. The draft is also saved in `localStorage`. Ratings are separate rows per author, so they never conflict.

**How is diary visibility enforced?** (`database/migrations/1764892800000_diaries.sql`, `services/diaries.js:23`)
A SQL function, `diary_visible_to(diary, viewer)`, holds the rule: the author always; "map" for everyone on the map; board diaries for the board's members; "friends" for friends of the author or of a board member. The diary list and the diary counts on the map both use the same function, so they cannot disagree.

## Realtime

**How does the live update work on serverless hosting?** (`server/src/services/realtime.js`, `client/js/realtime.js`)
Vercel functions can't keep WebSockets open. After each write in a dining session or board, the server publishes a tiny "changed" message to Ably (`publish`, line 66), and browsers listening with `EventSource` refetch the state from the API. The token from `/api/me/realtime` lets a browser subscribe only to its own session or board channels (`subscribeToken`, line 99).

**Why do board strokes appear before the pen lifts?**
Board members' tokens may also publish on that board's channel, so pen points go browser to browser (about 16 messages a second). The finished stroke is saved through the API, and that saved list is what everyone ends up with, so a lost live message doesn't matter.

**What if Ably is down or not configured?**
The client polls (every 3 s for sessions, 1.5 s for boards) and shows "Updating every few seconds". This is tested by running without `ABLY_API_KEY`.

**What went wrong in production?**
Two things. (1) The key was lower-cased when entered on a phone, so Ably answered 404. (2) Server publishes were anonymous, so Ably answered 401, "requires an identified client". Neither was visible at first because non-2xx answers were ignored. Fix: log Ably's own error message; the server now gets its own token as `pinty-server`, shared by concurrent publishes and renewed after a 401 (`publishToken`, line 50).

## Security

- **Passwords:** bcrypt cost 12. Unknown usernames still run a compare against a dummy hash, so response time doesn't reveal whether a user exists (`services/users.js:7,38`).
- **Sessions:** stored in Postgres and regenerated on login (`controllers/auth.js:10`). Cookies are `httpOnly`, `sameSite=lax`, and `secure` in production.
- **CSRF:** every `/api` write must be `application/json` (`middlewares/requireJson.js`, mounted at `app.js:85`). A plain HTML form can't send that, and `sameSite=lax` blocks cross-site cookies on such requests.
- **XSS:** user content is only ever set with `textContent` (`client/js/dom.js`), plus a strict CSP from Helmet (`app.js:29`).
- **SQL injection:** every query uses `$1` placeholders.
- **Google sign-in:** PKCE, state and nonce (`services/google.js:17,41`). Accounts are linked by Google's `sub`, never by email, because emails here are unverified and linking by email would allow account pre-hijacking.
- **Drawings:** validated stroke by stroke (`utils/drawing.js`): at most 1 500 strokes, 2 000 points per stroke and 60 000 points in total.

## Testing and deployment

**How do you know it works?**
370 Jest/Supertest tests against a real PostGIS database (98% statement coverage, enforced in CI). 21 Playwright tests in real Chromium, including axe accessibility, keyboard-only use, a 360 px layout, a restart for persistence and two browsers for realtime. Stryker mutation testing at 91%. A manual test table of 15 cases is in the report, §7.3.

**What is mutation testing?**
Stryker makes small changes to the code (flips `>` to `>=`, deletes a line) and checks that some test fails. 91% of these changes were caught.

**How is it deployed?**
Pushing to `main` deploys to Vercel. The build runs the migrations on Neon's direct connection, then publishes the client to the CDN and the API as a serverless function. Pull requests get preview URLs backed by a separate Neon branch database. A ruleset requires four CI checks before merging into `main` or `develop`.

## AI use

**Which parts did AI write?**
Most of the code, tests, configuration and documentation drafts (see `ai-use.md`). I chose the product and scope and made the design decisions (for example: friends-only by default, the public opt-out, per-diary visibility, live strokes). I set up every external service and secret, tested on my phone and computer, reported bugs, and reviewed and merged every pull request.

**Can you explain this part?** (Practise these)
Walk through `getMapRole`, the places query, the `UPDATE ... WHERE version = $2`, `diary_visible_to`, and `realtime.js`. These are the most likely "explain this code" picks.

## Scope changes since the outline

- Outline options done in a different form: live co-editing became live dining sessions and shared boards over Ably (not WebSocket + Yjs, which serverless hosting can't run). Nearby queries were built.
- Added: Google sign-in, tappable basemap shops, public ratings, diaries.
- Cut (the outline's own order: stretch first, then optional): photo upload, date-range queries and vector tiles (optional); public gallery, lines and polygons, GeoJSON import/export (stretch). None of them is half-built in the app.
- If asked "why not Yjs?": Vercel functions can't hold WebSockets. Entries use version checks instead, and live collaboration went where it matters most: dining sessions and drawing boards.
- Hosting changed from Render (needs a credit card) to Vercel + Neon.
