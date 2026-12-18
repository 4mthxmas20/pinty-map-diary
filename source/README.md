# Pinty

Pinty is a single-page app for maps you share with friends. You pin places on a map, write entries about your visits (alone or co-written with friends), and see a rating for each place that averages **only your own and your friends' ratings**.

- **Front end:** plain HTML, CSS and JavaScript (ES modules, no framework) + [MapLibre GL JS](https://maplibre.org/)
- **Back end:** Node.js + Express REST API, sessions stored in PostgreSQL
- **Database:** PostgreSQL + PostGIS

The browser only talks to the Express API on the same origin. Every request is validated, then checked against the session, friendships and map role on the server before any SQL runs.

## Contents

- [Quick start](#quick-start)
- [Test accounts](#test-accounts)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [API](#api)
- [Permissions](#permissions)
- [Design decisions](#design-decisions)
- [Testing](#testing)
- [Deployment (Neon + Render)](#deployment-neon--render)
- [Libraries and licences](#libraries-and-licences)

## Quick start

Requirements: Node.js 20+ and either Docker or a local PostgreSQL 16+ with PostGIS.

```bash
cd source
cp .env.example .env          # then set SESSION_SECRET
npm install

# Option A: Docker (also creates the pinty_test database on first start)
docker compose up -d

# Option B: an existing PostgreSQL with PostGIS installed
createdb pinty && createdb pinty_test

npm run migrate               # create the tables (database/migrations)
npm run seed                  # demo data and test accounts
npm run dev                   # http://localhost:3000
```

`npm run db:reset` drops everything and runs the migrations and seed again (refuses to run with `NODE_ENV=production`). To wipe the Docker database completely: `docker compose down -v && docker compose up -d`.

Schema changes go in a new file in `database/migrations/` (never edit an applied one); `npm run migrate` applies whatever is pending, and production runs it automatically on every start.

## Test accounts

All seed accounts use the password **`Password123!`**.

| User | Friends | On "Eating in Hung Hom" (alice's shared map) |
| --- | --- | --- |
| alice | bob, carol | owner (also owns the private map "My blacklist") |
| bob | alice, dave | editor |
| carol | alice (pending request to dave) | viewer |
| dave | bob | editor (added by the seed so his rating can be demonstrated) |

Demo: "Hung Hom Cooked Food Centre" has an entry co-written by alice (5★) and bob (4★), plus dave's 1★ entry. Logged in as **alice** the friends' average is 4.5 and dave's rating shows as "Rating visible to friends only"; logged in as **bob** (dave's friend) dave's rating is counted.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Start the server (`server/src/index.js`) |
| `npm run start:prod` | Apply pending migrations, then start (used by the Docker image) |
| `npm run dev` | Start with `node --watch` |
| `npm run migrate` / `migrate:down` | Apply / roll back database migrations |
| `npm run seed` | Load `database/seed.sql` |
| `npm run db:reset` | Drop, migrate and seed the development database |
| `npm test` | API tests (Jest + Supertest), one file at a time |
| `npm run test:coverage` | API tests with the coverage gate and an HTML report |
| `npm run test:e2e` | Browser tests (Playwright) for the M1–M10 checklist and accessibility |
| `npm run test:mutation` | Mutation testing (Stryker), about 15–30 minutes |
| `npm run smoke` | Smoke test against `BASE_URL` (a running or deployed app) |
| `npm run lint` | ESLint over server, tests and client |

Environment variables (see `.env.example`; the real `.env` is never committed):

| Variable | Purpose |
| --- | --- |
| `PORT` | Port to listen on (Render sets it) |
| `NODE_ENV` | `development`, `test` or `production` |
| `DATABASE_URL` | Main database connection string |
| `TEST_DATABASE_URL` | Database used by `npm test`; it is wiped on every run |
| `E2E_DATABASE_URL` | Database used by `npm run test:e2e` (default `pinty_e2e`); wiped on every run |
| `SESSION_SECRET` | Long random string used to sign the session cookie (required in production) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional: enable Sign in with Google (redirect URI `<origin>/api/auth/google/callback`) |
| `PUBLIC_URL` | Optional: public origin used for that redirect URI |
| `ABLY_API_KEY` | Optional: live updates for dining sessions via Ably; without it browsers poll |
| `AUTH_RATE_LIMIT` | Optional: login requests per IP per 15 minutes (default 100) |

## Project structure

```
source/
├── client/                 static SPA served by Express
│   ├── index.html
│   ├── css/                base.css, layout.css, components.css
│   └── js/
│       ├── main.js         hash router and view switching
│       ├── api.js          fetch wrapper and error handling
│       ├── state.js        current user and current map
│       ├── dom.js          safe element builder (textContent only)
│       ├── forms.js        fields, server error display, submit handling
│       ├── states.js       loading / empty / error / content states
│       ├── views/          home, mapEditor, placeTimeline, friends, myMaps, mapSettings, auth
│       └── components/     toast, modal, ratingInput, conflictDialog
├── server/
│   ├── src/
│   │   ├── index.js        reads env and listens
│   │   ├── app.js          middleware + routes (imported directly by tests)
│   │   ├── config/         env.js, db.js (pg Pool, transactions)
│   │   ├── routes/         auth, friends, maps, members, places, entries, authors
│   │   ├── controllers/    parse request → call service → send response
│   │   ├── services/       business logic and parameterised SQL
│   │   ├── validations/    express-validator rules
│   │   ├── middlewares/    requireAuth, requireJson, loadMapRole, validate, errorHandler
│   │   └── utils/          ApiError, catchAsync, geojson
│   └── tests/              Jest + Supertest
├── database/               migrations/, seed.sql
├── e2e/                    Playwright end-to-end tests
├── scripts/                seed, reset and smoke-test scripts
├── docs/TESTING.md         test strategy and requirement → test table
├── Dockerfile
├── docker-compose.yml
├── stryker.config.json
├── package.json
└── .env.example
```

## API

All endpoints live under `/api`, accept and return JSON, and every write must send `Content-Type: application/json`. Errors always look like:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid input",
             "details": [ { "field": "name", "message": "Name is 1-80 characters" } ] } }
```

| Method | Path | Access | Success / main errors |
| --- | --- | --- | --- |
| POST | /api/auth/register | Public | 201 user / 400, 409 |
| POST | /api/auth/login | Public | 200 user / 401 |
| POST | /api/auth/logout | Logged in | 204 |
| GET | /api/auth/me | Logged in | 200 user / 401 |
| GET | /api/auth/session | Public | 200 `{ user }` (user is `null` when logged out) |
| GET | /api/auth/providers | Public | 200 `{ google: boolean }` (is Sign in with Google configured) |
| GET | /api/auth/google | Public | 303 to Google (PKCE + state + nonce) / 404 when not configured |
| GET | /api/auth/google/callback | Public | 303 to `#/` (known account), `#/register/google` (new) or `#/login?error=…` |
| GET | /api/auth/google/pending | Public | 200 `{ pending }` — the Google profile awaiting a username, or `null` |
| POST | /api/auth/google/complete | Pending Google sign-in | 201 user / 400, 404 expired, 409 username taken |
| PATCH | /api/me/preferences | Logged in | 200 user / 400. Body: `shareRatings` (boolean) and/or `ratingScope` (`friends` \| `everyone`) |
| GET | /api/me/sessions | Logged in | 200 `{ sessions }`: dining sessions I am in that are still going |
| GET | /api/me/realtime[?sessionId=] | Logged in | 200 `{ enabled: false }`, or a subscribe-only Ably token for my channel (+ that session's) / 404 not a member |
| GET | /api/places/:placeId/dining-friends | Editor+ | 200 friends who can join a session here (friends who are editors/owner) |
| POST | /api/places/:placeId/sessions | Editor+ | 201 session. Body `{ memberIds? }` / 403 not a friend or not an editor |
| GET | /api/sessions/:sessionId | Member | 200 `{ session }`: status, members, dishes with everyone's scores / 404 |
| POST | /api/sessions/:sessionId/members | Host | 201. Body `{ userId }` / 403, 409 |
| DELETE | /api/sessions/:sessionId/members/:userId | Host, or the member leaving | 204 / 409 the host stays |
| POST | /api/sessions/:sessionId/dishes | Member, while ordering | 201. Body `{ name }` / 409 after ordering |
| DELETE | /api/sessions/:sessionId/dishes/:dishId | Whoever added it, or the host | 200 |
| PUT | /api/sessions/:sessionId/dishes/:dishId/rating | Member, while ordering | 200. Body `{ rating: 1-5 \| null, note? }` |
| POST | /api/sessions/:sessionId/finish | Host | 200: ordering ends, overall scoring starts |
| PUT | /api/sessions/:sessionId/overall | Member | 200. Body `{ rating: 1-5 \| null }` |
| POST | /api/sessions/:sessionId/close | Host | 201 `{ entryId }`: saved as a co-written entry (authors = members, rating = overall score) |
| GET | /api/places/:placeId/diaries | Viewer+ | 200 `{ diaries }` the viewer may read (`diary_visible_to`) |
| POST | /api/places/:placeId/diaries | Editor+ | 201. Body `{ title?, body?, drawing?, visibility }` (text or drawing required; up to 1 MB) |
| GET / PATCH / DELETE | /api/diaries/:diaryId | Reader / author / author or map owner | 200 / 200 / 204 |
| POST | /api/places/:placeId/boards | Editor+ | 201 shared board. Body `{ memberIds? }` (friends who are editors) |
| GET | /api/boards/:boardId[/strokes?after=] | Member | 200 board with strokes / strokes after an id |
| POST / DELETE | /api/boards/:boardId/strokes[/:strokeId] | Member (undo: own strokes, or the host) | 201 `{ id }` / 204 |
| POST | /api/boards/:boardId/close | Host | 201 `{ diaryId }`: saved as a shared diary. Body `{ title?, body?, visibility }` |
| GET | /api/me/boards | Logged in | 200 `{ boards }` open boards I am on |
| GET | /api/health | Public | 200 `{ status: 'ok' }` / 503 when the database is unreachable |
| GET | /api/friends | Logged in | 200 `{ friends, incoming, outgoing }` |
| POST | /api/friends/requests | Logged in | 201 / 400 self, 404, 409 exists |
| POST | /api/friends/requests/:userId/accept | Addressee | 200 / 404 |
| DELETE | /api/friends/requests/:userId | Either party | 204 (decline or cancel) / 404 |
| DELETE | /api/friends/:userId | Either friend | 204 / 404 |
| GET | /api/maps | Logged in | 200 maps I own or joined (with `myRole`) |
| POST | /api/maps | Logged in | 201 / 400 |
| GET | /api/maps/:mapId | Viewer+ | 200 map + `myRole` / 404 |
| PATCH | /api/maps/:mapId | Owner | 200 / 403, 404 |
| DELETE | /api/maps/:mapId | Owner | 204 / 403 |
| GET | /api/maps/:mapId/members | Viewer+ | 200 owner + members |
| POST | /api/maps/:mapId/members | Owner | 201 / 403 not a friend or private map, 409 |
| PATCH | /api/maps/:mapId/members/:userId | Owner | 200 |
| DELETE | /api/maps/:mapId/members/:userId | Owner, or the member leaving | 204 |
| GET | /api/maps/:mapId/places?bbox=minLng,minLat,maxLng,maxLat | Viewer+ | 200 GeoJSON FeatureCollection with `friendAvg`, `friendCount` |
| GET | /api/maps/:mapId/places?near=lng,lat[&radius=m] | Viewer+ | Same, plus `distanceM` per place, nearest first; `radius` (1–100000 m) keeps places within that distance. Combines with `bbox` |
| GET | /api/maps/:mapId/places?limit=n | Viewer+ | At most `n` (1–5000) places, in the same order; when more match, adds `truncated: true`, `total` and the GeoJSON `bbox` of the whole map. Combines with the filters above |
| POST | /api/maps/:mapId/places | Editor+ | 201 Feature / 400, 403 |
| GET | /api/places/:placeId | Viewer+ | 200 Feature (with `mapId` and friend average) |
| PATCH | /api/places/:placeId | Editor+ | 200 Feature (`lng` and `lat` must come together) |
| DELETE | /api/places/:placeId | Creator (editor) or owner | 204 |
| GET | /api/places/:placeId/entries?limit=&cursor= | Viewer+ | 200 one page of entries (newest visit first, 20 by default, up to 100) with authors and visible ratings, plus `nextCursor` for the next page (keyset pagination) |
| POST | /api/places/:placeId/entries | Editor+ | 201 + `ETag` (creator becomes first author) |
| GET | /api/entries/:entryId | Viewer+ | 200 + `ETag: "v<version>"` |
| PATCH | /api/entries/:entryId | Co-author | 200 + new `ETag` / 412 `VERSION_CONFLICT` with `current`, 428 without `If-Match` |
| DELETE | /api/entries/:entryId | Creator (editor) or owner | 204 |
| POST | /api/entries/:entryId/authors | Co-author | 201 / 403 not a friend or not an editor |
| DELETE | /api/entries/:entryId/authors/:userId | Creator, or the author leaving | 204 / 409 last author |
| PUT | /api/entries/:entryId/authors/me/rating | Co-author | 200 (rating 1–5 or `null`; does not change the version) |

Beyond the original spec table: `GET /api/auth/session` (a public boot check so a logged-out visit does not log a failed request), `GET /api/places/:placeId` (used by the place timeline), and writes without a JSON content type get `415`.

## Permissions

Every permission is decided on the server. A resource you cannot see returns **404** (so its existence is not revealed); a resource you can see but lack the role for returns **403**.

| Action | Viewer | Editor | Owner | Extra condition |
| --- | --- | --- | --- | --- |
| View map, places, entries | ✓ | ✓ | ✓ | Map must be shared (except for the owner) |
| Add, move, edit places | | ✓ | ✓ | |
| Delete places | | Own only | ✓ | |
| Write a new entry | | ✓ | ✓ | |
| Edit an entry's text, rate it | | | | Must be a co-author of that entry |
| Invite a co-author | | | | Inviter is an author; invitee is the inviter's friend and an editor or owner of this map |
| Delete an entry | | Own only | ✓ | |
| Change settings, manage members, delete map | | | ✓ | Only friends can be invited as members |

Roles are resolved in one query (`services/permissions.js`); routes for `/places/:id` and `/entries/:id` first look up the owning map (`loadPlace` / `loadEntry`) and then share the same `requireMapRole(minRole)` middleware.

## Design decisions

- **Optimistic locking for co-written entries.** `GET` returns `ETag: "v<version>"`; `PATCH` must send `If-Match`. The version check and the write are one `UPDATE … WHERE id = $1 AND version = $2`, so nothing slips in between. A stale version gets `412` plus the latest entry; the client shows both versions side by side and never loses the draft (also backed up to `localStorage`).
- **Ratings are separate from text.** Each author's rating is its own `entry_authors` row, so two people rating at once never conflict, and rating does not bump the version.
- **Friends-only average in SQL.** One query averages per person first and then across people, counting only the viewer and their accepted friends. Non-friend authors show "Rating visible to friends only" — an individual stranger's score is never sent to the browser.
- **Anonymous public average.** The same query also averages (per person, then across people) every user who rated the same real-world spot on any map — matched by `osm_id` (set when a place is added from a basemap POI) or by the same name within 50 m — excluding users who opted out (`share_ratings`). It is returned as `publicAvg` only from 3 raters (`publicCount` is always returned), so a single score can never be read off the map.
- **Unfriending does not remove anyone** from shared maps or co-authored entries, so data never changes by accident. The owner can remove members manually; the UI says so when unfriending.
- **Making a map private hides it from all members** (they get 404) without deleting their membership, so making it shared again restores access.
- **Deleting a user** keeps the places and entries they created (`created_by` becomes `NULL`); deleting a map cascades to its places, entries and authors.
- **Sign in with Google** uses the authorization code flow with PKCE, a one-time `state` and a `nonce`; only the server talks to Google. Accounts are linked by Google's stable `sub` id, **never by email**: Pinty does not verify emails, so linking by email would let someone pre-register a victim's address and take over their account. A Google email already used by a password account is refused with a message. New Google users choose a username (friends find each other by it); Google-only accounts have no password.
- **Dining sessions** are open (add and score dishes) → rating (each member gives an overall score) → closed (saved as one entry). Members see each other's scores inside the session; the saved entry's text lists dish names only, and its dish table shows each person's score only to their friends, like author ratings. After every write the server publishes a tiny "changed" message to Ably (`pinty:session:<id>`, and `pinty:user:<id>` for invites); browsers subscribe over Ably's Server-Sent Events endpoint with a short-lived subscribe-only token, then refetch. Without a key, or if the live connection drops, they poll.
- **Diaries and shared boards.** Drawings are vector strokes (`{ c, w, e?, p: [[x, y], …] }`, coordinates 0–10000 of the canvas), validated on the server and rendered on a canvas at any size. Who may read a diary is one SQL function, `diary_visible_to(diary, viewer)`: the author; board members; anyone on the map for `map`; the author's (or any board member's) friends for `friends`. Lists and the map's `diaryCount` both use it. On a board, browsers publish pen points to Ably while drawing (members get a token with publish rights on that board's channel only); each finished stroke is saved through the API, which is what late joiners and polling clients see.
- **Security:** bcrypt (cost 12), session id regenerated on login, `httpOnly` + `sameSite=lax` cookies (`secure` in production), JSON-only writes as CSRF defence, Helmet CSP, rate limiting on `/api/auth`, parameterised SQL only, and user content rendered with `textContent` / `setDOMContent` (never `innerHTML`).

## Testing

See **[docs/TESTING.md](docs/TESTING.md)** for the full strategy and a table mapping every requirement to the test that checks it.

| Layer | Command | Runs in CI |
| --- | --- | --- |
| Lint | `npm run lint` | every push |
| API and integration tests: 218 tests, incl. a 102-case permission matrix, race conditions, coverage gate ≥95% lines / ≥80% branches | `npm run test:coverage` | every push |
| End-to-end browser tests: M1–M10, keyboard-only use, 360px layout, axe accessibility scan, no console errors | `npm run test:e2e` | every push |
| Production Docker image + smoke test | `docker build` + `npm run smoke` | every push |
| Mutation testing (score 91%, build breaks below 85%) | `npm run test:mutation` | weekly / on demand |
| Production smoke test | `npm run smoke` | daily / on demand |

## Deployment (Neon + Render)

> The live demo at <https://pinty-pied.vercel.app> runs on **Vercel + Neon** instead (no credit card needed): see `vercel.json`, `api/index.js` and the `vercel-build` script, and the root [README](../README.md#-deploy-your-own) for the steps. The Render setup below still works.

The app and the API are one Docker service on Render (same origin, so session cookies just work), and the database is Neon's managed PostgreSQL with PostGIS. Every push runs CI; Render deploys a commit only after its checks pass, and the container applies pending migrations on start.

```
git push ─▶ GitHub Actions (lint · API tests · e2e · Docker image + smoke)
              │ all green
              ▼
           Render builds source/Dockerfile ─▶ npm run migrate ─▶ server ─▶ /api/health ─▶ live
                                                   │
                                                   ▼
                                           Neon PostgreSQL + PostGIS
```

**1. Database (Neon)**

1. Create a project at [neon.com](https://neon.com) (pick a region near Render's, e.g. Singapore).
2. Copy the connection string (it ends in `?sslmode=require`).
3. Nothing else: the first deploy runs the migrations, which enable PostGIS and create the tables.

**2. Application (Render Blueprint)**

1. In Render, choose **New → Blueprint** and connect this GitHub repository. Render reads `render.yaml` at the repository root.
2. When asked, paste the Neon connection string as `DATABASE_URL`. `SESSION_SECRET` is generated automatically and `NODE_ENV` is `production`.
3. Deploy. Render builds `source/Dockerfile`, the container runs `npm run migrate`, and Render waits for `/api/health` to return 200 before switching traffic.
4. Optional demo data: from your machine run `DATABASE_URL="<neon string>" NODE_ENV=production npm run seed` (only on an empty database).

`render.yaml` sets `autoDeployTrigger: checksPass`, so a commit with failing CI is never deployed, and a failed deploy keeps the previous version running.

**3. Protect the main branch (GitHub settings)**

Settings → Branches → add a rule for `main`: require a pull request and require the status checks *Lint*, *API tests + coverage*, *End-to-end (Playwright)* and *Production image + smoke test*. Then nothing reaches production without passing them.

**4. Production smoke test**

Add repository secrets `SMOKE_BASE_URL` (your Render URL), `SMOKE_USERNAME` and `SMOKE_PASSWORD` (a dedicated account; do not reuse the public demo password in a real deployment). The *Production smoke test* workflow then runs daily and on demand (Actions → Production smoke test → Run workflow).

Notes:

- A free Render instance sleeps when idle; the first request can take up to a minute (the smoke test waits up to two).
- `app.set('trust proxy', 1)` is required behind Render's HTTPS proxy for the `secure` session cookie.
- Never commit `.env`; check that no connection string appears in `git log -p`.

## Libraries and licences

| Library | Use | Licence |
| --- | --- | --- |
| express | HTTP server and routing | MIT |
| pg | PostgreSQL client | MIT |
| express-session, connect-pg-simple | Sessions stored in PostgreSQL | MIT |
| bcrypt | Password hashing | MIT |
| express-validator | Input validation | MIT |
| helmet | Security headers | MIT |
| express-rate-limit | Login rate limiting | MIT |
| dotenv | Loading `.env` | BSD-2-Clause |
| node-pg-migrate | Database migrations | MIT |
| jest, supertest, eslint | Testing and linting (dev only) | MIT |
| @playwright/test | End-to-end tests (dev only) | Apache-2.0 |
| @axe-core/playwright | Accessibility checks (dev only) | MPL-2.0 |
| @stryker-mutator/core, jest-runner | Mutation testing (dev only) | Apache-2.0 |
| MapLibre GL JS 5.6.0 (CDN) | Map rendering | BSD-3-Clause |
| OpenFreeMap "Liberty" style | Basemap tiles | Map data © OpenStreetMap contributors (ODbL), OpenMapTiles |
| PostGIS | Spatial types and queries | GPL-2.0 (database extension, not bundled) |

Repositories used for ideas and patterns only (no code copied): MapLibre's drag-a-point example, uMap, dirt-simple-postgis-http-api, martin, node-express-boilerplate, RealWorld, node-postgres transaction docs.
