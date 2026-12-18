# Changelog

All notable changes to Pinty. The format follows [Keep a Changelog](https://keepachangelog.com/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.3.1] — 2026-12-18

### Added
- Large maps load by area: `GET /maps/:id/places?limit=` caps the places sent and, when there are more, adds `truncated`, `total` and the map's GeoJSON `bbox`. Maps with more than 500 places open with 500 and then load only the area in view after each pan or zoom (2,009-place map: 590 KB → 147 KB on open, 44 KB at street level). Smaller maps load as before.
- `.github/workflows/keep-warm.yml` keeps the live site's function and database warm on weekdays, 09:00–19:00 HKT (cold `/api/health` 1.9 s → warm 0.36 s), within Neon's free compute budget.
- Video presentation (replaces the live presentation): script and storyboard in `demo/video/`, and `tools/video/` to make the narration (Kokoro text-to-speech), record the deployed app in one or two browsers with the narration's timing, add subtitles and remove the demo data afterwards. The script focuses on the implementation: request pipeline, SQL permission and version checks, trigger-maintained averages, real time on serverless hosting, and how performance was measured.
- Slides with screenshots of real runs (`demo/img/`): load test of v1.2.5 and v1.3.0 on one machine, `Server-Timing` and a 304 from `curl`, `EXPLAIN ANALYZE`, slow-4G page loads, the triggers' write cost and a from-scratch check, coverage and Playwright reports.
- `docs/performance.md`: production figures after the move to Singapore (§4) and a same-machine re-run (§2.6); raw files in `docs/perf/`.
- Demo data on the live site: `tools/demo-data/seed.js` adds 25 users, their friendships and 10 shared maps of real Kowloon places (OpenStreetMap, `tools/demo-data/places.json`) with rated, co-written entries and diaries, all through the public API. Safe to re-run; it leaves the seed accounts' demo facts unchanged.

### Changed
- `tools/package-submission.sh` writes the three Canvas files to `dist/canvas/`: report PDF, a PDF with the link to the public repository (Option A; `docs/repository-link.html`) and the video. The student ID is no longer stored in the repository: the scripts take it from `STUDENT_ID` and write PDFs with it only to `dist/`. `tools/record-demo.js` is replaced by `tools/video/record.js`.

## [1.3.0] — 2026-12-17

Performance release. Measured on a stress-test data set of 12,010 places and 115,347 ratings; full method and numbers in [`source/docs/performance.md`](source/docs/performance.md).

### Changed
- A map of 2,009 places loads in 146 ms instead of 1,173 ms (p50), and the server handles 97 requests a second at 50 concurrent clients instead of 12.
- The map's averages come from two tables the database keeps up to date with triggers: each person's rating sum and count per place, and each place's public average. Tests compare them with a from-scratch computation after random changes and concurrent writes.
- The map query filters first, joins one row per place, and counts readable diaries set-based instead of calling a function per diary.
- A place's entries come 20 at a time, with "Show older entries" (keyset pagination: `?limit` and `?cursor`, response field `nextCursor`).
- The front end is one minified JavaScript file and one CSS file (esbuild) instead of 31 files; on a slow mobile connection the login page is ready 37% sooner. CI runs the browser tests against this bundle.
- API responses are `Cache-Control: private, no-cache`: never stored by a shared cache, revalidated by the browser with the ETag (304, no body).

### Added
- `Server-Timing` on every API response: server time, database time and number of queries.
- `npm run perf` (latency percentiles, load test, scaling, 304 revalidation), `npm run perf:pages` (cold page loads in Chromium, optionally on emulated slow 4G) and `npm run perf:seed` (the stress-test data set, local databases only).
- A test that fails if the number of queries per request grows with the number of places.

## [1.2.5] — 2026-12-08

### Fixed
- Entries without a dish table no longer show a stray word "false" under the text.
- Dining sessions: a friend's update no longer takes the cursor out of the dish-name field while you are typing.

### Added
- Submission package: report (`report.pdf`), contribution declaration, `ai-use.md`, demo slides, script, Q&A notes and a backup recording, plus `tools/build-docs.js`, `tools/record-demo.js` and `tools/package-submission.sh`.
- `database/schema.sql`, generated from the migrations by `npm run db:schema`, with a test that keeps it in sync.
- README section for markers: test accounts, environment variables, setup steps and known limitations.
- Browser tests for both fixes (21 in total). `PW_CHROMIUM_PATH` lets the browser tests use an already-installed Chromium.

## [1.2.4] — 2026-12-08

### Fixed
- Live updates, for real this time: a `clientId` in the message body is not enough for Ably's "identified client" rule, so the server now gets its own short-lived token as `pinty-server` and publishes with it (cached, shared by concurrent publishes, renewed on expiry or a 401).

## [1.2.3] — 2026-12-08

### Fixed
- Live updates now reach browsers: Ably refused the server's messages with "operation not permitted as it requires an identified client", so the server now names itself (`clientId: pinty-server`) when it publishes.

## [1.2.2] — 2026-12-08

### Fixed
- Live updates: the server's "something changed" messages to Ably are now checked. An error answer is logged with Ably's own message, server errors and network failures are retried once, and the timeout is 4 s instead of 1.5 s.

## [1.2.1] — 2026-12-08

### Fixed
- My maps: the list sat flush against its card with the colour dot hanging outside; each map is now its own card, and "1 places" reads "1 place".
- One shape system across the app: containers 24 px, content blocks 16 px, everything you tap is a pill (switch groups, the rating control and docks are now pills inside and out), dots and avatars are circles.
- `ABLY_API_KEY` pasted on a phone with invisible characters or quotes around it now works: only the `appId.keyId:secret` part is used. Failed token requests log the key name and Ably's own message (never the secret).
- Selected toggles all use the brand gradient; map visibility uses the same choice cards as diaries; the colour dot lost its white ring, which looked wrong in dark mode.

## [1.2.0] — 2026-12-03

### Added
- **Play mode.** Pinty now has two sides, Eat and Play, with big entrances on the home page and an Eat ⇄ Play switch at the bottom of the map and place pages.
- **Diaries** at a place: text and/or a hand drawing (vector strokes), visible to only you, your friends, or everyone on the map. Friends' diaries at the same place are listed after you write yours. Places with diaries turn purple on the map in Play mode.
- **Drawing together**: friends draw on one shared board; with Ably the strokes appear as they are drawn, otherwise each stroke syncs when it is finished. The host saves the board as a shared diary.
- Diary editor with a Write ⇄ Draw switch at the bottom; colours, brush sizes, eraser and undo.

### Changed
- **New look**: an Instagram-style gradient palette on white and liquid-glass surfaces, replacing the heavy orange and black.
- **Navigation at the bottom**: a floating glass tab bar (Home, My maps, Friends, Profile); every mode switch lives in a glass dock at the bottom. Log out moved to Profile.
- Drawing pages hide the tab bar to give the canvas room.
- Checked every page at 320–1440 px: no sideways scrolling or off-screen elements.

### Fixed
- A mistyped `ABLY_API_KEY` no longer breaks live updates with a server error: the key is trimmed and validated, and if Ably rejects it the app falls back to polling and logs why.

## [1.1.0] — 2026-12-02

### Added
- **Dining sessions.** Friends eating together start a session at a place, add dishes and score them on their own phones with live updates. The host ends ordering, everyone gives the place an overall score, and the meal is saved as one co-written entry with a dish-by-person score table. Invites follow the co-author rule (friend + editor of the map). In the saved entry, each person's dish scores are visible only to their friends.
- **Realtime via Ably** (optional `ABLY_API_KEY`): the server publishes a small "changed" message after each write, and browsers subscribe over Ably's Server-Sent Events endpoint with short-lived, subscribe-only tokens. Without a key, or when the connection drops, browsers poll every few seconds.
- A banner while you are in a dining session, so invited friends see it straight away.
- **Friends ⇄ Everyone** switch on every map: alongside the friends-only average, an anonymous **public average** across every Pinty user who rated the same real-world place (matched by OpenStreetMap id, or the same name within 50 m), shown from 3 raters. The choice is remembered per user.
- **Settings page** (tap your @username): opt out of contributing to public averages, and choose the default rating view.
- API: `GET/POST /api/places/:id/sessions…`, `/api/sessions/:id/…`, `GET /api/me/sessions`, `GET /api/me/realtime`, `PATCH /api/me/preferences`; places now return `osmId`, `publicAvg`, `publicCount`; entries return `dishes`.

### Changed
- The README no longer credits an author by name.

### Fixed
- The rating control no longer wraps "No rating" onto several lines on narrow phones.

## [1.0.0] — 2026-12-02

First public release. Live at <https://pinty-pied.vercel.app>.

### Core
- Shared and private maps with owner / editor / viewer roles; only friends can be invited.
- Places on a MapLibre map: click to add, drag to move, GeoJSON from PostGIS with `bbox` filtering.
- Co-written entries with optimistic locking (`ETag` / `If-Match` → `412` and a side-by-side conflict dialog); drafts are kept.
- Friends-only ratings: averaged per person, then across people, counting only the viewer and their friends.
- Friend requests, sessions in PostgreSQL, bcrypt, Helmet CSP, rate limiting, JSON-only writes, `textContent`-only rendering.

### Added
- **Sign in with Google** (OpenID Connect code flow with PKCE, `state` and `nonce`). Accounts link by Google `sub`, never by email; new Google users pick a username.
- **Location (LBS)**: the map locates the user, sorts places nearest first with distances, and offers *Add at my location*. API: `GET /api/maps/:id/places?near=lng,lat&radius=m` (PostGIS geography).
- **Tappable shops and landmarks** on the basemap, like Google Maps: tap to see name, type and distance, then add to the map with name and category prefilled.
- **Frosted-glass design**: Apple-style translucent surfaces, system font, pill buttons, a floating place panel on desktop and an iOS bottom sheet on phones; light and dark mode; solid fallback for *Reduce transparency*.
- **Deployment on Vercel + Neon** (free tier, no card): Express runs as one serverless function, `client/` is served from the CDN with Helmet's security headers, migrations run at build time. Previews use a separate Neon branch.
- README in English and Simplified Chinese, `CONTRIBUTING.md` with the branch model, and a PR template.

### Changed
- Faster map view: the basemap loads in parallel with the API, MapLibre runs only on the map view, modules are preloaded, assets are content-hashed and cached for a year, and the serverless cold start no longer hashes with bcrypt.

### Fixed
- End-to-end CI job: runners pinned to Ubuntu 24.04 (Playwright 1.56 cannot install Chromium on 26.04), and the accessibility checks no longer flake on dialog animations or newer Chromium console wording.

