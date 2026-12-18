<div align="center">

# 📍 Pinty

**Maps you make with friends.**
Pin places, write about them together, and see ratings from the people you actually trust.

[![CI](https://github.com/4mthxmas20/pinty-map-diary/actions/workflows/ci.yml/badge.svg)](https://github.com/4mthxmas20/pinty-map-diary/actions/workflows/ci.yml)
[![Mutation testing](https://github.com/4mthxmas20/pinty-map-diary/actions/workflows/mutation.yml/badge.svg)](https://github.com/4mthxmas20/pinty-map-diary/actions/workflows/mutation.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![PostGIS](https://img.shields.io/badge/PostgreSQL-PostGIS-4169E1?logo=postgresql&logoColor=white)
![MapLibre](https://img.shields.io/badge/MapLibre_GL-5.6-396CB2?logo=maplibre&logoColor=white)
![Tests](https://img.shields.io/badge/tests-409_API_%2B_22_e2e-brightgreen)
![Coverage](https://img.shields.io/badge/coverage-%E2%89%A595%25_lines-brightgreen)
![Mutation score](https://img.shields.io/badge/mutation_score-91%25-brightgreen)

[**Live demo**](https://pinty-pied.vercel.app) · [For markers](#-for-markers-comp3421) · [Features](#-features) · [Quick start](#-quick-start) · [Architecture](#-architecture) · [API](source/README.md#api) · [Deploy](#-deploy-your-own) · [简体中文](README.zh-CN.md)

<img src="docs/images/map.jpg" alt="A shared map of Hung Hom: a frosted-glass panel lists nearby places by distance, and a popup shows a 4.5 friends' average" width="860">

</div>

---

## ✨ Why Pinty?

Public review sites average everyone — strangers, bots and paid reviewers. Pinty flips that around:

> **The only ratings that count are yours and your friends'.**

You build maps together (*"Eating in Hung Hom"*, *"My blacklist"*), pin places on them, and write visit entries — alone or **co-written with friends**. Every place shows a rating averaged *only across you and your accepted friends* — and, when you want a wider view, one tap switches to the **anonymous public average** of everyone on Pinty. A stranger's individual score is never shown.

## 🚀 Features

| | |
| --- | --- |
| 🗺️ **Shared maps** | Private or shared maps with **owner / editor / viewer** roles. Only friends can be invited. |
| 📍 **Location-aware (LBS)** | The map finds you on open, shows the blue dot, sorts places **nearest first** with distances, and can **add a place at your location**. Server-side `?near=lng,lat&radius=m` uses PostGIS geography for true metres. |
| 🏪 **Tappable shops & landmarks** | Like Google Maps: tap any restaurant, café, shop or station on the basemap (OpenStreetMap data) to see its name and type, then **add it to your map in one tap** with the name and category prefilled. |
| 📌 **Drag-and-drop places** | Click to add, drag to move. Viewport-based loading with PostGIS `bbox` queries returning GeoJSON. |
| ✍️ **Co-written entries** | Invite friends as co-authors. Concurrent edits are protected by **optimistic locking** (`ETag` / `If-Match` → `412` with a side-by-side conflict dialog). Drafts are never lost. |
| 🎨 **Play: diaries & drawing together** | Pinty has two sides: **Eat** (ratings) and **Play**. In Play, write a diary at a place — words, a hand drawing, or both — and choose who reads it (only me / friends / everyone on the map); then see your friends' diaries at the same place. Or open a **shared board** and draw on one canvas together: pen strokes stream live between phones (Ably), and the board is saved as a shared diary. |
| 🍽️ **Dining sessions** | Eating together? Start a session at a place: everyone adds dishes and scores them **on their own phone, live** (Ably realtime, with polling as a fallback). When ordering ends, each person gives the place an overall score and the meal is saved as a **co-written entry** with a dish-by-person score table. |
| 🌍 **Friends ⇄ Everyone** | Switch any map between the friends-only average and an **anonymous public average** across every Pinty user who rated the same real-world place (matched by OpenStreetMap id, or same name within 50 m). Shown only from 3 raters; anyone can opt out in Settings; the choice of view is remembered per user. |
| ⭐ **Friends-only ratings** | Each co-author rates separately. The average is computed in SQL — per person first, then across people — counting only you + your friends. |
| 🔑 **Sign in with Google** | One-click login (OAuth 2.0 + PKCE) alongside username / password. Accounts link by Google ID, never by email, to prevent takeover. |
| 👥 **Friends** | Send / accept / decline / cancel requests; unfriending never silently removes anyone from your maps. |
| 🔒 **Secure by default** | bcrypt, regenerated sessions, `httpOnly` cookies, JSON-only writes (CSRF), Helmet CSP, rate limiting, parameterised SQL, no `innerHTML`. Hidden resources return **404**, forbidden ones **403**. |
| 🪟 **Liquid-glass UI** | Instagram-style gradient palette on white, liquid-glass surfaces, a floating bottom tab bar, and every mode switch (Eat ⇄ Play, Friends ⇄ Everyone, Write ⇄ Draw) in a glass dock at the bottom. Floating place panel on desktop, iOS bottom sheet on phones. Light & dark mode; solid fallback with *Reduce transparency*; checked for overflow from 320 px to 1440 px. |
| ⚡ **Fast** | Basemap loads in parallel with the API, MapLibre is loaded only on the map view, every module is preloaded, and assets are content-hashed and cached for a year. |
| ♿ **Accessible** | Keyboard-only flows, 360 px mobile layout, axe-core scan in CI, zero console errors. |

<table>
  <tr>
    <td width="50%"><img src="docs/images/map-dark.jpg" alt="Diaries at a place in Play mode, dark theme"></td>
    <td width="50%"><img src="docs/images/timeline.jpg" alt="Place timeline with friends' average and co-written entries"></td>
  </tr>
  <tr>
    <td align="center"><sub>Play mode in dark theme — diaries at a place</sub></td>
    <td align="center"><sub>Place timeline — friends' average, co-authors, hidden stranger ratings</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/phone.jpg" alt="Pinty on a phone: the Eat and Play home, the map with its bottom dock, diaries at a place, and the drawing editor"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub>On a phone — Eat / Play home, the map with modes in the bottom dock, diaries, and drawing</sub></td>
  </tr>
</table>

## 🌐 Live demo

**👉 <https://pinty-pied.vercel.app>**

Sign in with Google, or log in with any seed account, password **`Password123!`**:

Allow location access when asked to see places sorted by distance (the demo places are around Hung Hom, Hong Kong).

| User | Try this |
| --- | --- |
| `alice` | Owner of *Eating in Hung Hom*. Open **Hung Hom Cooked Food Centre** → average **4.5**; dave's rating is hidden (not her friend). |
| `bob` | Editor. Same place → dave's rating **is** counted (he's bob's friend). |
| `carol` | Viewer — read-only, has a pending request to dave. |
| `dave` | Editor, friends with bob only. |

The live site also has **25 demo users** (`mei_wong`, `kenji_lau`, `priya_shah`, …, same password) with **10 more shared maps** of real Kowloon restaurants and cafés from OpenStreetMap: about 120 places, 280 entries (a quarter co-written) and 45 diaries, some with drawings. [`tools/demo-data/seed.js`](tools/demo-data/seed.js) creates them through the public API, so every write goes through the same validation, permission checks and triggers as real use. The four accounts above still behave as described.

> The demo database is shared and public — please don't store anything personal.

## 📋 For markers (COMP3421)

Everything needed to run, check and mark Pinty, in one place. The submission is solo (Group 2, Liu Yiyuan) and follows the **vibe-coding route**; see [`ai-use.md`](ai-use.md).

| | |
| --- | --- |
| **Deployment URL** | **<https://pinty-pied.vercel.app>** (Vercel + Neon PostgreSQL/PostGIS; API live, data persists) |
| **Report** | `report.pdf` · contribution declaration: `contribution-declaration.pdf` · AI use: [`ai-use.md`](ai-use.md) |
| **Test accounts** | `alice`, `bob`, `carol`, `dave` — password `Password123!` (see [Live demo](#-live-demo) for what each one shows) |
| **Video presentation** | About 10 minutes, with subtitles: submitted on Canvas. Script and storyboard: [`demo/video/storyboard.md`](demo/video/storyboard.md); rebuild it with the tools in [`tools/video/`](tools/video) |
| **Rebuild the package** | `node tools/build-docs.js` rebuilds the PDFs from their HTML sources (`docs/report/report.html`, …); `STUDENT_ID=… bash tools/package-submission.sh` writes the three Canvas files to `dist/canvas/` (report PDF, a PDF with the link to this repository, and the video if it has been built) |
| **Schema & seed** | [`source/database/schema.sql`](source/database/schema.sql), [`source/database/seed.sql`](source/database/seed.sql) (the app itself applies [`source/database/migrations/`](source/database/migrations)) |

**1. Prerequisites:** Node.js 20+ (22 recommended), and Docker *or* PostgreSQL 16+ with the PostGIS extension.

**2. Install**
```bash
cd source
npm install
cp .env.example .env          # then edit SESSION_SECRET (any long random string)
```

**3. Environment variables** (`source/.env`; never committed — [`.env.example`](source/.env.example) lists them)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string (Docker default: `postgres://pinty:pinty_dev@localhost:5432/pinty`) |
| `SESSION_SECRET` | yes in production | Signs the session cookie |
| `TEST_DATABASE_URL` | for `npm test` | A separate database the tests wipe (`…/pinty_test`) |
| `PORT`, `NODE_ENV` | no | Default `3000`, `development` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PUBLIC_URL` | no | Sign in with Google; the button is hidden without them |
| `ABLY_API_KEY` | no | Live updates; without it, dining sessions and boards refresh every few seconds |

**4. Database setup**
```bash
docker compose up -d          # PostGIS on :5432, also creates pinty_test
npm run migrate               # same result as: psql "$DATABASE_URL" -f database/schema.sql
npm run seed                  # demo data and the four test accounts
```

**5. Run:** `npm run dev`, then open <http://localhost:3000>. Tests: `npm test` (API, 409), `npm run test:e2e` (browser, 22), `npm run smoke` (against `BASE_URL`).

**6. Known limitations**
- Free hosting: the server and database sleep when idle. A scheduled request (`.github/workflows/keep-warm.yml`) keeps them warm on weekdays, 09:00–19:00 Hong Kong time; outside those hours the first request takes about 1.5 s longer. Both run in Singapore, next to Hong Kong.
- Basemap shops come from OpenStreetMap: names and types only, with no opening hours, photos or reviews.
- "Same place" across maps (public averages) is matched by OpenStreetMap id, or by the same name within 50 m. Two different shops with the same name next to each other would be merged.
- Emails are not verified, so Google sign-in refuses an email already used by a password account rather than linking them (this prevents account takeover).
- Login rate limiting is in memory, per serverless instance, so it is approximate on Vercel.
- Drawings are vector strokes (up to 1 500 per board); there is no photo upload.
- Realtime needs Ably. Without it, everything still works, by polling.

## ⚡ Quick start

**Requirements:** Node.js 20+ and Docker (or a local PostgreSQL 16+ with PostGIS).

```bash
git clone https://github.com/4mthxmas20/pinty-map-diary.git
cd pinty-map-diary/source
cp .env.example .env          # set SESSION_SECRET to a long random string
npm install
docker compose up -d          # PostGIS on :5432 (+ pinty_test database)
npm run migrate               # create tables
npm run seed                  # demo data & test accounts
npm run dev                   # → http://localhost:3000
```

<details>
<summary><b>Run the tests</b></summary>

```bash
npm run lint
npm test                 # 409 API & integration tests against real PostGIS
npm run test:coverage    # + coverage gate (≥95% lines, ≥80% branches)
npm run test:e2e         # 22 Playwright tests: M1–M10 flows, keyboard, mobile, axe, dining, diaries
npm run test:mutation    # Stryker, ~15–30 min (score 91%, fails below 85%)
BASE_URL=http://localhost:3000 npm run smoke
```

The suite includes a **102-case permission matrix** (every endpoint × every role) and race-condition tests for concurrent edits. See [`source/docs/TESTING.md`](source/docs/TESTING.md).
</details>

## 🏗️ Architecture

```
 Browser (vanilla ES modules + MapLibre GL)
        │  same-origin JSON  /api/*
        ▼
 Express 5 ──▶ validate ──▶ requireAuth ──▶ loadMapRole ──▶ controller ──▶ service (SQL)
        │                                                                     │
        └── express-session (stored in Postgres)                             ▼
                                                              PostgreSQL + PostGIS
```

- **No front-end framework.** Hash router, a tiny safe DOM builder, ~10 views. The only build step bundles and minifies `client/` with esbuild into one JS and one CSS file under a content-hashed folder for the CDN (`scripts/buildStatic.js`).
- **Location queries in PostGIS**: `ST_Distance` / `ST_DWithin` on `geography` for real metres, combined with the friends-only average in one SQL statement.
- **Measured performance**: every API response carries `Server-Timing`; per-person rating sums and public averages are kept by triggers, so a 2,009-place map loads in 146 ms instead of 1,173 ms and the server handles 8× the load. Method and numbers → [`source/docs/performance.md`](source/docs/performance.md).
- **One permission resolver** (`services/permissions.js`) decides every role in a single query.
- **Migrations run on every start**, so deploys are just `git push`.

```
source/
├── client/      static SPA (views/, components/, css/)
├── server/src/  routes → controllers → services, validations, middlewares
├── server/tests Jest + Supertest
├── e2e/         Playwright + axe-core
├── database/    SQL migrations & seed
└── Dockerfile   production image (non-root, healthcheck)
```

Full API reference, permission table and design decisions → **[`source/README.md`](source/README.md)**.

## ☁️ Deploy your own

Pinty needs a Node.js host plus a **managed Postgres with PostGIS** — [Neon](https://neon.com)'s free plan works. The live demo runs on **Vercel + Neon**, no credit card required.

<details open>
<summary><b>Vercel + Neon (free, no card) — used by the live demo</b></summary>

1. Create a Neon project and copy its **pooled** and **direct** connection strings.
2. `cd source && npx vercel link`, then add the env vars (Production):

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon **pooled** string (`…-pooler…?sslmode=require`) |
   | `DATABASE_URL_UNPOOLED` | Neon **direct** string — used for migrations at build time |
   | `SESSION_SECRET` | a long random string (`openssl rand -hex 48`) |
   | `NODE_ENV` | `production` |
   | `ABLY_API_KEY` | *optional* — live dining sessions ([Ably](https://ably.com) free plan); without it, sessions poll every 3 s |

3. `npx vercel deploy --prod`. The build runs the migrations, [`source/vercel.json`](source/vercel.json) serves `client/` from the CDN with the same security headers as Helmet, and `/api/*` runs the Express app as one serverless function ([`source/api/index.js`](source/api/index.js)).
4. Optional demo data: `DATABASE_URL="<direct string>" NODE_ENV=production npm run seed` (empty database only).

</details>

<details>
<summary><b>Render (Docker) + Neon</b></summary>

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/4mthxmas20/pinty-map-diary)

Uses [`render.yaml`](render.yaml) and `source/Dockerfile`; paste the Neon string as `DATABASE_URL`, `SESSION_SECRET` is generated. The container runs migrations on start and Render waits for `/api/health`. Render requires a card on file even for the free plan.

</details>

Verify any deployment with `BASE_URL=https://your-app npm run smoke` — it checks the database, HTTPS sessions, PostGIS writes and optimistic locking end to end.

## 🧰 Tech stack

**Front end:** HTML · CSS · JavaScript (ES modules) · [MapLibre GL JS](https://maplibre.org/) · [OpenFreeMap](https://openfreemap.org/) tiles
**Back end:** Node.js · Express 5 · express-session · express-validator · Helmet · bcrypt
**Data:** PostgreSQL · PostGIS · node-pg-migrate
**Auth:** sessions in Postgres · Sign in with Google (OpenID Connect + PKCE)
**Quality:** Jest · Supertest · Playwright · axe-core · Stryker · ESLint · GitHub Actions
**Hosting:** Vercel · Neon · Docker / Render

## 🤝 Contributing

```
main ← release/* ← develop ← feature/* · fix/* · ui/* · docs/* · chore/*
  ↑
hotfix/*
```

- **`main`** is production (the live site); **`develop`** is where work is integrated.
- Branch from `develop` with a prefix — `feature/`, `fix/`, `ui/`, `docs/`, `chore/` — and open a PR back into `develop`.
- Releases go `develop` → `release/vX.Y.Z` → `main`; urgent fixes use `hotfix/*` from `main`.
- CI (lint, API tests + coverage, e2e, Docker smoke) must pass before merging.

Full rules: **[CONTRIBUTING.md](CONTRIBUTING.md)**.

## 📄 Acknowledgements

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [OpenMapTiles](https://openmaptiles.org/), served by [OpenFreeMap](https://openfreemap.org/). Rendering by [MapLibre GL JS](https://maplibre.org/) (BSD-3-Clause). Third-party licences are listed in [`source/README.md`](source/README.md#libraries-and-licences).

<div align="center"><sub>Made with 📍 for friends who argue about where to eat.</sub></div>
