# Video presentation: script and storyboard

Pinty · Liu Yiyuan · COMP3421 final project · about 10 minutes

Generated from `demo/video/scenes.js` by `tools/video/storyboard.js`. Narration: Kokoro-82M text-to-speech, voice `af_heart`. Subtitles are burned in, and also supplied as a separate `.srt` file.

## 1. Title (0:00)

*Shot:* Slide 1

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00 | Title slide | Hello! This is my COMP3421 final project, Pinty. |
| 0:06 | Name and student ID on the slide | I'm Liu Yiyuan, student ID ‹student ID›, and this is a solo project. |
| 0:13 | Note: narration by an AI voice | Pinty is a collaborative map diary for friends. This video focuses on how it is built and how I made it fast. The voice is an AI voice, as declared in my ai-use.md file. |

## 2. The problem (0:26)

*Shot:* Slide 2

| Time | On screen | Narration |
| --- | --- | --- |
| 0:26 | Bullets | Public review sites mix in strangers, bots and ads. |
| 0:30 | "Friends-only" box | So in Pinty, the first score you see is the average of you and your accepted friends. An anonymous public average sits beside it. |

## 3. Architecture (0:39)

*Shot:* Slide 4

| Time | On screen | Narration |
| --- | --- | --- |
| 0:40 | Client bullet | The client is plain JavaScript modules and MapLibre, with no framework. |
| 0:45 | Server bullet | The server is an Express 5 REST API with 61 endpoints, in layers: routes, middleware, controllers and services. |
| 0:53 | Database bullet | Data lives in PostgreSQL with PostGIS on Neon, and migrations run on every deployment. |
| 1:01 | Live and hosting bullets | Vercel serves the files from its CDN and the API as one serverless function in Singapore. |

## 4. Request pipeline and correctness in SQL (1:08)

*Shot:* Slide 5

| Time | On screen | Narration |
| --- | --- | --- |
| 1:09 | Route chain | Every route is the same chain. Bad input gets a 400. If you cannot see the map, the answer is 404, so private maps stay hidden. |
| 1:18 | Permission SQL | Your role comes from one SQL expression, and a role that is too low gets a 403. |
| 1:24 | Version-check SQL | For co-writing, each entry has a version, and the update only matches if it is unchanged, in the same statement as the write. Otherwise the server answers 412, with the latest version. |

## 5. Demo: log in and home (1:37)

*Shot:* Browser (desktop), starting at `/#/login`

| Time | On screen | Narration |
| --- | --- | --- |
| 1:38 | Login page with "Continue with Google" | Now the deployed app. You can register, sign in with Google, or use a username and password. |
| 1:44 | Type alice / password, press Log in | I'll log in as alice, one of the test accounts in the seed data. |
| 1:48 | Home: Eat and Play cards, "Your maps", tab bar | The home page lists her maps, with Eat and Play modes, and a tab bar for maps, friends and profile. |
| 1:54 | Click the "Eating in Hung Hom" card | Let's open the shared map, Eating in Hung Hom. |

## 6. Demo: the map (2:03)

*Shot:* Browser (desktop), signed in as alice, starting at `/#/maps/2`

| Time | On screen | Narration |
| --- | --- | --- |
| 2:04 | Map with the place list; "you are the owner" | alice owns this map. bob is an editor, and carol can only view it. |
| 2:09 | Hover down the list: distances 30 m, 240 m… | The list is the text version of the map, sorted nearest first. The distances come from PostGIS, computed on geography in the same query that loads the places. |
| 2:19 | Click "Hung Hom Cooked Food Centre": the map flies there, popup | Selecting a place flies the map there, and shows the friends' score and entry count. |
| 2:24 | Click the basemap shop "Reactor Cafe" | The basemap's own shops can be tapped too. This cafe isn't on our map yet. |
| 2:32 | "Add to this map" → form already filled → Add place | Add to this map fills in its name and category from OpenStreetMap. |
| 2:45 | Drag the new point a little to the east | Dragging the point sends a patch with the new coordinates. |
| 2:56 | Reload the page: the new place is still listed | After a reload it's still here: it's in the database, not just on the screen. |

## 7. Demo: friends-only ratings (3:07)

*Shot:* Browser (desktop), signed in as alice, starting at `/#/maps/2`

| Time | On screen | Narration |
| --- | --- | --- |
| 3:07 | Bottom dock: Friends → Everyone → Friends | The switch at the bottom changes which ratings the map shows: friends, or the anonymous public average. |
| 3:14 | Open "Hung Hom Cooked Food Centre" | Let's open the Hung Hom Cooked Food Centre. |
| 3:26 | "Friends' average 4.5 · 2 people" | alice sees four point five from her circle: her own five stars, and bob's four. |
| 3:31 | "Everyone 3.3 · 3 people" | dave rated it one star, but he isn't alice's friend, so he is left out of her score. He still counts in the public average of three point three, without being named. |
| 3:41 | Scroll to dave's entry: "Rating visible to friends only" | On dave's entry, alice only sees that his rating is for his friends. |

## 8. Stored averages, kept exact by triggers (3:46)

*Shot:* Slide 7

| Time | On screen | Narration |
| --- | --- | --- |
| 3:47 | Slide 7: trigger diagram | Computing those two averages for a whole map was the hardest part. |
| 3:51 | Diagram arrows | Now two tables store partial results. place_ratings keeps one row per place and person, and place_public each place's public average. Triggers update them in the same transaction as each write, so they are never stale. |
| 4:05 | Advisory lock bullet | Twin places, the same shop on different maps, share a public average, so each recompute takes an advisory lock per place, in id order: no lost updates, no deadlocks. |
| 4:17 | Terminal: 0.444 vs 0.018 ms; 0 mismatches | This is a real run on a stress data set. 2,000 random rating changes cost 0.44 ms each with the triggers, and 0.02 ms without. Below, both tables are rebuilt from the raw ratings: 0 differences. |

## 9. Demo: write and co-author an entry (4:33)

*Shot:* Browser (desktop), signed in as alice, starting at `/#/places/<new café>`

| Time | On screen | Narration |
| --- | --- | --- |
| 4:34 | The new cafe's page → "Write an entry" | Back in the app, alice writes an entry for the new cafe. |
| 4:38 | Type title and text, choose 4 stars | A title, the date, a few words, and her own rating. |
| 4:50 | Publish → the friends' average shows 4.0 | When she publishes, the triggers update the stored figures, and the friends' average shows four at once. |
| 4:56 | "Invite co-author" → Bob Lee → Invite | She invites bob as a co-author, so he can edit it too. |

## 10. Demo: two people edit the same entry (5:01)

*Shot:* Two browsers: alice | bob, starting at `/#/places/<new café>`

| Time | On screen | Narration |
| --- | --- | --- |
| 5:02 | alice (left) and bob (right) both press Edit | Now the version check in action. alice on the left and bob on the right both edit that entry. |
| 5:08 | bob adds a sentence and saves → version 2 | bob saves first. His save becomes version two. |
| 5:12 | alice saves from version 1 → "Someone saved this entry first" with both texts | alice saves from version one. The update matches no row, the server answers four twelve, and Pinty shows both texts side by side instead of overwriting bob. |
| 5:23 | "Edit my draft on top of the latest" → merge → Save → version 3 | She merges his sentence into her draft and saves version three. Nothing is lost. |

## 11. Live together on serverless hosting (5:30)

*Shot:* Slide 6

| Time | On screen | Narration |
| --- | --- | --- |
| 5:31 | Slide 6 | Real time was the other hard part. A Vercel function cannot hold a WebSocket, so after each write the server publishes a small changed event to Ably, and browsers refetch through the normal, permission-checked API. |
| 5:46 | Pen points bullet | For drawing, board members get an Ably token to publish pen points straight to each other. The saved strokes stay the source of truth, and if Ably is down, the page falls back to polling. |

## 12. Demo: dining session (live) (5:58)

*Shot:* Two browsers: alice | bob, starting at `/#/places/1`

| Time | On screen | Narration |
| --- | --- | --- |
| 5:58 | alice: "Start a dining session" → tick Bob Lee → Start | Here it is in a dining session. alice starts one and invites bob. |
| 6:04 | bob: banner "… invited you" → Join | bob joins from a banner. |
| 6:08 | alice adds "Roast goose rice" → appears for bob; "Live" badge | alice adds a dish. It appears on bob's screen within a second, and the badge shows the connection is live. |
| 6:15 | bob adds "Milk tea" | bob adds one too. |
| 6:18 | Both tap stars; averages update in both windows | Each scores every dish on their own phone, and the averages update on both screens. |
| 6:24 | alice: Finish ordering → both give an overall score | Then each gives the whole meal a score. |
| 6:32 | Save as entry → entry with a dish table and two authors | Saving turns the session into one entry, with a dish table and both of them as authors. |

## 13. Demo: Play mode and drawing together (6:38)

*Shot:* Two browsers: alice | bob, starting at `/#/places/6?mode=play`

| Time | On screen | Narration |
| --- | --- | --- |
| 6:39 | Both at Hung Hom Promenade in Play mode: diaries list | Play mode shows diaries instead of ratings. |
| 6:42 | Scroll to "Sunset by the harbour" with its drawing | bob's diary has a drawing, and he shared it with everyone on the map. |
| 6:46 | alice: "Draw together" → Bob Lee → Start drawing; bob joins from the banner | alice starts a shared board, and bob joins. |
| 6:57 | Both draw; the other line appears while drawing | Each sees the other's line while it is being drawn, before the pen lifts. |
| 7:07 | alice: Save as diary → "Harbour walk" → appears for bob, both as authors | alice saves it as a diary, with both of them as authors. |

## 14. Demo: who can read a diary (7:17)

*Shot:* Browser (desktop), signed in as dave, starting at `/#/places/6?mode=play`

| Time | On screen | Narration |
| --- | --- | --- |
| 7:18 | dave at Hung Hom Promenade, Play mode | Here is dave, who isn't alice's friend. |
| 7:20 | Only "Sunset by the harbour" is listed | He sees bob's public diary, but not alice's diaries for friends. The same rule filters the list and the map counts, and a test checks both agree. |

## 15. Server-Timing and HTTP caching (7:31)

*Shot:* Slide 8

| Time | On screen | Narration |
| --- | --- | --- |
| 7:32 | curl: first response headers | Every API response carries a Server-Timing header. Here the full map spent 80 ms in the database, over 3 queries. |
| 7:40 | Cache-Control and 304 | The same response is marked private, no-cache: no shared cache may keep personal data. When the browser sends back the ETag and nothing has changed, the answer is a 304 with an empty body, so 600 KB are not sent again. |

## 16. EXPLAIN ANALYZE: where the time went (7:57)

*Shot:* Slide 9

| Time | On screen | Narration |
| --- | --- | --- |
| 7:57 | EXPLAIN: v1.2.5 660 ms | Then EXPLAIN ANALYZE shows the plan. The original query took 660 ms, joining every rating and grouping at the end. |
| 8:07 | EXPLAIN: v1.3.0 94 ms | Now it filters the requested places first, and reads the stored averages with one join: 94 ms. A test also fails if the number of queries ever grows with the number of places. |

## 17. Keyset pagination (8:20)

*Shot:* Slide 10

| Time | On screen | Narration |
| --- | --- | --- |
| 8:21 | Keyset SQL | Entries come in pages of 20. The cursor is the date and id of the last entry, and an index in that order lets the database jump straight there. |
| 8:30 | EXPLAIN: index scan, 1.5 ms | The plan confirms it: an index scan on the new index, no sort, 1.5 ms for page 2. Page 15 costs the same, and a new entry never shifts the next page, as an offset would. |

## 18. One minified bundle (8:44)

*Shot:* Slide 11

| Time | On screen | Narration |
| --- | --- | --- |
| 8:45 | npm run build output | On the client, esbuild bundles 28 modules into one minified, content-hashed file, and the browser tests run against that bundle. |
| 8:54 | Slow 4G page loads | On an emulated slow 4G connection, the login page went from 36 requests to 7, and is ready in 1.36 seconds instead of 2.14. |

## 19. Load test, same machine (9:06)

*Shot:* Slide 12

| Time | On screen | Narration |
| --- | --- | --- |
| 9:07 | Both terminals | Finally, the load test. I ran the original version and the current one on the same machine and the same data. |
| 9:14 | Highlighted numbers | The full map went from 613 to 86 ms, a page of entries from 151 KB to 10, and with 50 clients at once, throughput rose from 19 to 148 requests a second, with no errors. |

## 20. Testing and quality (9:30)

*Shot:* Slide 15

| Time | On screen | Narration |
| --- | --- | --- |
| 9:31 | "409" and "22" boxes | 409 API tests run against a real PostGIS database, and 22 Playwright tests drive real browsers, including two users at once, a phone screen, keyboard-only use, and accessibility checks. |
| 9:46 | "91%" and "4" boxes | Mutation testing catches 91% of injected bugs, and four CI checks must pass before any merge. |

## 21. Real test runs (9:54)

*Shot:* Slide 16

| Time | On screen | Narration |
| --- | --- | --- |
| 9:55 | Coverage report and Playwright report | These are today's runs: 98.4% statement coverage, and all 22 browser tests passed against the bundle, none flaky. |

## 22. Limitations, AI use, close (10:04)

*Shot:* Slide 17

| Time | On screen | Narration |
| --- | --- | --- |
| 10:05 | Limitations column | Since then, big maps load only the area in view, and a scheduled ping keeps the site warm on weekdays. What remains: cold starts at night, and no photo upload yet. |
| 10:16 | AI-use column | On AI use: I took the vibe-coding route. Claude Code generated most of the code; I set the scope and design, tested, and reviewed every change, as declared in ai-use.md. |
| 10:29 | "Thank you" | Everything, including the performance data, is in my submission. Thank you for watching! |

**Total: about 10:36**
