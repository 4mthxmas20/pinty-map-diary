# Demo script (target 7 minutes, hard limit 8)

> **Superseded.** The teaching team replaced the live presentation with a 10-minute video (due 20 Dec 2026). The video's script and storyboard are in [`video/storyboard.md`](video/storyboard.md). This page and `qa-prep.md` are kept for reference.

Group 2 · Pinty · Liu Yiyuan

**Before you start (5 minutes earlier)**

- Open https://pinty-pied.vercel.app once to warm up the server (the first request after a quiet period can take a few seconds).
- Browser A (normal window): log in as `alice` / `Password123!`.
- Browser B (private window, or another device): log in as `bob` / `Password123!`.
- Put A and B side by side. Zoom the browser to 110–125% so the room can read it.
- Open `demo/slides.pdf` in a third window.
- **Plan B:** if the network fails, play `demo/backup-demo.webm`, or run locally:
  `cd source && docker compose up -d && npm run migrate && npm run seed && npm run dev` (http://localhost:3000).

| Time | Show | Say (short) |
| --- | --- | --- |
| 0:00–0:40 | Slides 1–2 | "Pinty is a map diary for groups of friends. Public reviews are full of strangers and ads, so the score that matters here is the average of you and your friends." |
| 0:40–1:10 | Slide 4 (architecture) | "Plain JavaScript and MapLibre in the browser, an Express REST API, PostgreSQL with PostGIS on Neon, deployed on Vercel. Every route goes through one permission check." |
| 1:10–2:20 | A: Home → Eat → *Eating in Hung Hom* | Tap **Locate** (or explain that the list is sorted by distance). Tap a shop on the basemap → **Add to this map**: the name and category are filled in. Drag the new point. |
| 2:20–3:10 | A: Hung Hom Cooked Food Centre | "alice sees 4.5 from her friends only. dave rated it too, but he isn't alice's friend." Switch **Friends ⇄ Everyone** in the bottom dock → 3.3 from 3 people. B (bob) opens the same place → his friends-only average differs. |
| 3:10–4:00 | A and B: same entry → **Edit** in both | Save in B, then save in A → the conflict dialog shows both versions; the draft is not lost. "Each save checks the version number in the same SQL statement as the write." |
| 4:00–5:20 | A: **Start a dining session** with bob | B gets the banner → **Join**. A adds a dish; it appears in B in under a second (**Live** badge). Both tap stars. A: **Finish ordering** → both give an overall score → **Save as entry** → the entry shows the dish table and both authors. |
| 5:20–6:30 | A: switch to **Play** → **Draw together** with bob | Both draw: the other person's line appears while they are still drawing. **Save as diary** with "Friends". Show that the diary appears under Play for both. (Optional: log in as `dave` to show he can't see it.) |
| 6:30–7:00 | Slide 8 (quality) | "370 API tests on a real PostGIS database, 21 browser tests including accessibility, 91% mutation score, four required CI checks, preview deployments for every pull request." |
| 7:00–7:30 | Slide 9 | Limitations and next steps. AI use: "vibe-coding route, declared in ai-use.md; I set the scope, made the decisions, set up all the services, tested on devices and reviewed every change." **Questions?** |

**If something goes wrong live**

- Live update slow: point to the "Updating every few seconds" badge. It falls back to polling and catches up within 3 seconds.
- Map tiles not loading: the place list on the side is the same data. Continue from the list.
- Logged out unexpectedly: log in again. Both test accounts have the same password.
