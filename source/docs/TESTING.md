# Testing Pinty

How we know the core features work, and how to check that the tests themselves are good enough.

## Layers

| Layer | Tool | What it proves | Runs |
| --- | --- | --- | --- |
| Lint | ESLint | No undefined variables, unused code or obvious mistakes | Every push (CI) |
| API and integration (405 tests) | Jest + Supertest against a real PostGIS database | Every endpoint, permission rule, status code, SQL query and race condition | Every push (CI), `npm test` |
| Coverage gate | Jest coverage thresholds | No large area of server code is untested (CI fails below 95% lines / 80% branches) | Every push (CI) |
| End-to-end (22 tests) | Playwright (Chromium) + axe-core | The real UI flows M1–M10 in a browser, keyboard use, mobile layout, accessibility, no console errors | Every push (CI), `npm run test:e2e` |
| Production image | Docker + smoke test | The exact image Render runs starts, migrates the database and serves the core flow | Every push (CI) |
| Mutation testing | Stryker | The tests fail when the code is wrong (not just that they execute it) | Weekly and on demand |
| Production smoke test | `scripts/smoke.js` | The live deployment works: database, sessions over HTTPS, PostGIS writes, optimistic locking | Daily and on demand |
| Performance | `scripts/perf.js`, `scripts/perfPages.js` on the `perf:seed` data set | Latency percentiles, throughput under load, scaling with data size, page loads on slow 4G ([`performance.md`](performance.md)) | Before and after each optimisation |

## Running everything locally

```bash
cd source
npm run lint
npm test                 # API tests (TEST_DATABASE_URL)
npm run test:coverage    # same, with the coverage gate and an HTML report in coverage/
npm run test:e2e         # Playwright; uses E2E_DATABASE_URL (default: the pinty_e2e database)
npm run test:mutation    # Stryker, ~15-30 min; report in reports/mutation/index.html
BASE_URL=http://localhost:3000 npm run smoke
```

The API tests rebuild their database from the migrations, the end-to-end tests reset to `seed.sql` before each test, and the smoke test creates and deletes its own private map. None of them touch the development database.

## How we make sure the tests are complete

1. **Every rule has a test.** The table below maps each requirement in the implementation plan to the test that checks it. A requirement without a row here is a gap.
2. **Permissions are tested exhaustively, not by example.** `permissionMatrix.test.js` is a table of every protected endpoint × owner / editor / viewer / non-member / member of a private map, with the expected status for each (102 cases). Adding an endpoint means adding a row.
3. **Coverage is a floor, not a goal.** CI fails if coverage drops below the thresholds, which catches new code merged without tests. High coverage alone does not prove the assertions are right, which is why we also run mutation testing.
4. **Mutation testing checks the tests.** Stryker makes hundreds of small changes to the server code (flip a comparison, drop a condition, empty a function) and reruns the tests. A change the tests do not notice ("survived") shows a missing assertion.
5. **Every gap found gets a test.** The first mutation run scored 75.75%: deleting a place or an entry was "tested" only by its 204 status (Stryker emptied the delete function and nothing failed), nonexistent ids were never requested, error codes and success bodies were rarely asserted, and versions of 10 or more were never used. `contract.test.js` closes these gaps; the score rose to 91.2% (52 survivors left, see below). The same rule applies to bugs: the member list query once failed (`ORDER BY` on a `UNION`), and `members can list the owner and members` now covers it.
6. **Bugs found while testing are fixed at the root.** The end-to-end suite once failed from its 41st test on: the login rate limit (100 per 15 minutes) was doing its job. The test server now raises the limit, while `rateLimit.test.js` still checks the real one. The Docker job found that the production session cookie is only set behind HTTPS; the smoke test can now send the `X-Forwarded-Proto` header Render's proxy adds. For example, the member list query once failed (`ORDER BY` on a `UNION`); `members can list the owner and members` now covers it.
7. **The safety nets are tested too.** We checked that the console-error guard and the axe scan fail when an error or an unlabeled input is injected.

## Mutation testing results

| Run | Mutants | Killed / timed out | Survived | Score |
| --- | --- | --- | --- | --- |
| First run | 730 | 497 / 56 | 155 | 75.75% |
| After adding `contract.test.js` | 729 | 601 / 64 | 52 | 91.22% |

The build breaks below 85%. The remaining survivors were reviewed and accepted:

- **Message wording** (`'Please log in'` → `''`): the error *codes* are asserted; the human text is free to change.
- **Logging** (`console.error` on/off): has no observable behaviour to test.
- **Defensive id checks** in `loadMapRole.js`: unreachable, because the validators reject bad ids before the loaders run.
- **Redundant checks** backed by the database (for example the duplicate friend request check, which the unique index also enforces).
- **Error-handler optional fields** (`if (err.details)` → `if (true)`): JSON omits `undefined` properties, so the output is identical.

## Requirement → test

API tests are in `server/tests/`, end-to-end tests in `e2e/`.

### Authentication and sessions

| Requirement | Test |
| --- | --- |
| Register: 201, logged in afterwards | `auth.test.js` › creates the account and logs in; `e2e/core.spec.js` › M1 |
| Invalid fields → 400 with per-field details | `auth.test.js` › invalid fields return 400…; password needs letters and digits; `e2e/core.spec.js` › M1: server validation messages… |
| Duplicate username (case-insensitive) / email → 409 | `auth.test.js` › duplicate username…; `edgeCases.test.js` › a duplicate email names the email field |
| Wrong password and unknown user give the same 401 | `auth.test.js` › wrong password and unknown user… |
| Protected routes → 401 when logged out | `auth.test.js` › protected routes return 401…; `permissionMatrix.test.js` › logged-out requests |
| Session id regenerated on login | `auth.test.js` › login issues a new session id |
| Session invalid after logout | `auth.test.js` › the session is invalid after logout |
| Session of a deleted account rejected | `edgeCases.test.js` › a session for a deleted account is rejected |
| Login rate limiting (only on /api/auth) | `rateLimit.test.js` |
| Still logged in after refresh (M1) and after a server restart (M7) | `e2e/core.spec.js` › M1; `e2e/restart.spec.js` › M7 |

### Permissions

| Requirement | Test |
| --- | --- |
| Full matrix: view / edit / delete maps, members, places, entries, authors, ratings for each role | `permissionMatrix.test.js` (102 cases) |
| No access → 404, too low a role → 403 | `permissionMatrix.test.js`; `permissions.test.js` |
| Members lose access while a map is private, regain it when shared | `permissions.test.js` › members get 404 after the map is made private; `edgeCases.test.js` › …restores member access |
| Editors delete only their own places and entries | `permissions.test.js`; `entries.test.js` › editors delete only their own entries… |
| Only friends can be invited; not to a private map; no duplicates; not yourself | `permissions.test.js` › members › … |
| Members may leave; only the owner removes others | `permissions.test.js` › the owner changes roles; members can leave… |
| Viewer UI has no add / edit / drag (M4) | `e2e/core.spec.js` › M4 |
| Invited editor sees the map (M2) | `e2e/core.spec.js` › M2 |

### Friends

| Requirement | Test |
| --- | --- |
| Request, accept, list | `friends.test.js` › request, accept and list friends |
| Cannot friend yourself (400); unknown user (404); duplicate either way (409) | `friends.test.js` |
| Only the addressee accepts; decline, cancel, unfriend | `friends.test.js` |
| Unfriending keeps the person on shared maps | `edgeCases.test.js` › unfriending keeps the person on shared maps |

### Places and maps

| Requirement | Test |
| --- | --- |
| Places as GeoJSON with coordinates round-tripped through PostGIS | `permissions.test.js` › an editor can add and move a place; `scripts/smoke.js` |
| bbox viewport filter | `friendAvg.test.js` › bbox filters places to the viewport |
| Input limits (name length, coordinates, category, colour, visibility) | `edgeCases.test.js` › input boundaries |
| lng and lat must come together | `permissions.test.js` › lng and lat must be sent together |
| Drag a place and it stays after refresh (M3) | `e2e/core.spec.js` › M3 |
| Deleting a map cascades; deleting a user keeps their content | `edgeCases.test.js` › data lifecycle |

### Co-written entries and version conflicts

| Requirement | Test |
| --- | --- |
| Creator becomes first author (transaction) | `entries.test.js` › the creator automatically becomes the first author |
| Future visit date rejected; field limits | `entries.test.js` › a future visit date is rejected; `edgeCases.test.js` › entry fields… |
| GET returns `ETag: "v<n>"`; stale If-Match → 412 with `current`; retry with new version → 200 | `entries.test.js` › stale If-Match returns 412 with the latest entry |
| Missing If-Match → 428; unrecognised tag → 412 | `entries.test.js`; `edgeCases.test.js` |
| Two simultaneous saves: exactly one wins | `edgeCases.test.js` › two saves with the same version… |
| Non-author cannot edit or rate | `entries.test.js` › a non-author edit returns 403; a non-author cannot rate |
| Rating does not bump the version | `entries.test.js` › rating does not bump the version |
| Co-author invite: must be author, friend and editor | `entries.test.js` › co-authors › … |
| Last author cannot be removed (409), even with concurrent removals | `entries.test.js` › removing the last author returns 409; `edgeCases.test.js` › two authors leaving at once… |
| Conflict dialog keeps the draft; focus returns to Save (M5) | `e2e/core.spec.js` › M5 (both tests) |

### Friends-only average

| Requirement | Test |
| --- | --- |
| No ratings → null average, count 0 ("No friend ratings yet") | `friendAvg.test.js` › no ratings yet… |
| Strangers' ratings excluded; friends' friends not counted | `friendAvg.test.js` › a stranger's rating does not change the viewer's average |
| Per-person average first | `friendAvg.test.js` › ratings are averaged per person first |
| Non-friend ratings hidden on the timeline | `friendAvg.test.js` › non-friends' individual ratings are hidden…; `e2e/core.spec.js` › M6 |
| Stored per-person sums and public averages always equal a from-scratch computation (every change, cascades, 400 random changes, two concurrent writers) | `aggregates.test.js` |
| The map's written-out diary rule agrees with `diary_visible_to()` for every diary and viewer | `aggregates.test.js` › the written-out diary rule… |
| Query count does not grow with the number of places (no N+1) | `serverTiming.test.js` |

### Performance features

| Requirement | Test |
| --- | --- |
| API responses are private and revalidate with 304 | `caching.test.js` |
| Entry pages cover every entry once, in order; a new entry does not shift the next page; bad cursors are 400; the index serves the page | `pagination.test.js`; `e2e/pagination.spec.js` |
| The build has one hashed JS and CSS bundle and nothing points at the sources | `buildStatic.test.js`; the whole e2e suite runs against the bundle in CI |
| Server-Timing on every API response, separate per request | `serverTiming.test.js` |

### Security and robustness

| Requirement | Test |
| --- | --- |
| `<script>` stored and returned as data, never executed | `safety.test.js`; UI uses `textContent` everywhere (axe and console checks in e2e) |
| SQL-looking input treated as data | `safety.test.js` › SQL-looking input is treated as data |
| CSP and security headers | `safety.test.js` › security headers are set; `scripts/smoke.js` |
| Writes must be JSON (415) | `auth.test.js` › writes without a JSON content type are rejected |
| Malformed JSON 400, oversized body 413, unexpected error 500 without details, unknown API path JSON 404 | `edgeCases.test.js` › error handling; `auth.test.js` › unknown API paths… |
| Health check reports database status | `edgeCases.test.js` › health check |
| Nonexistent ids → 404 (never 500); deletes really remove rows | `contract.test.js` › resources that do not exist…; deletes really delete |
| Every error has the documented `{ code, message }` shape; success bodies are complete | `contract.test.js`; `permissionMatrix.test.js` (checks codes on every 403/404) |
| Partial updates change only the fields sent; versions ≥ 10 work | `contract.test.js` › partial updates |

### UI quality (manual checklist M8–M10)

| Requirement | Test |
| --- | --- |
| 360px wide: add place → write entry, no horizontal scroll (M8) | `e2e/core.spec.js` › M8 |
| Keyboard only: log in, select a place, write an entry; visible focus; dialogs return focus (M9) | `e2e/keyboard.spec.js` |
| No console errors (M10) | Every e2e test (auto fixture in `e2e/fixtures.js`; only the deliberate 412 in M5 is allowed) |
| No serious or critical WCAG 2.1 AA violations | `e2e/a11y.spec.js` |

## What is still manual

- Visual design and wording, judged by a person.
- Real touch dragging on a phone (the e2e tests drag with a mouse).
- Screen reader behaviour beyond what axe checks automatically.
- The real basemap tiles (the e2e tests replace them with a blank style so they never depend on the tile service).
