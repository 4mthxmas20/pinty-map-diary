// Script and storyboard for the ~10-minute video presentation.
// One source for everything: tools/video/* reads it to make the narration,
// record the screen, time the subtitles and print demo/video/storyboard.md.
//
// Each scene has a `kind`:
//   slide  – a slide from demo/slides.html (number in `slide`)
//   app    – one desktop browser, 1600×900
//   duo    – alice (left) and bob (right) side by side, 800×900 each
//   phone  – one phone-sized browser (390×844) on a plain background
// Each line has `say` (narration and subtitle), `show` (what is on screen, for
// the storyboard), optionally `sub` (subtitle text when it should differ from
// what is spoken, e.g. digits) and optionally `do` (a step in tools/video/record.js that
// starts when the line starts).

// The student ID is not kept in the repository: set STUDENT_ID when building the video.
const STUDENT_ID = process.env.STUDENT_ID || '‹student ID›';
const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const spokenId = process.env.STUDENT_ID ? [...STUDENT_ID].map((c) => (/\d/.test(c) ? DIGITS[c] : c.toUpperCase())).join(' ') : 'not set';

module.exports = [
  {
    id: 'title', kind: 'slide', slide: 1, heading: 'Title',
    lines: [
      { show: 'Title slide', say: 'Hello! This is my COMP3421 final project, Pinty.' },
      { show: 'Name and student ID on the slide', say: `I'm Liu Yiyuan, student ID ${spokenId}, and this is a solo project.`, sub: `I'm Liu Yiyuan, student ID ${STUDENT_ID}, and this is a solo project.` },
      { show: 'Note: narration by an AI voice', say: 'Pinty is a collaborative map diary for friends. This video focuses on how it is built and how I made it fast. The voice is an AI voice, as declared in my AI use file.', sub: 'Pinty is a collaborative map diary for friends. This video focuses on how it is built and how I made it fast. The voice is an AI voice, as declared in my ai-use.md file.' },
    ],
  },
  {
    id: 'problem', kind: 'slide', slide: 2, heading: 'The problem',
    lines: [
      { show: 'Bullets', say: 'Public review sites mix in strangers, bots and ads.' },
      { show: '"Friends-only" box', say: 'So in Pinty, the first score you see is the average of you and your accepted friends. An anonymous public average sits beside it.' },
    ],
  },
  {
    id: 'architecture', kind: 'slide', slide: 4, heading: 'Architecture',
    lines: [
      { show: 'Client bullet', say: 'The client is plain JavaScript modules and MapLibre, with no framework.' },
      { show: 'Server bullet', say: 'The server is an Express five REST API with sixty-one endpoints, in layers: routes, middleware, controllers and services.', sub: 'The server is an Express 5 REST API with 61 endpoints, in layers: routes, middleware, controllers and services.' },
      { show: 'Database bullet', say: 'Data lives in PostgreSQL with PostGIS on Neon, and migrations run on every deployment.' },
      { show: 'Live and hosting bullets', say: 'Vercel serves the files from its CDN and the API as one serverless function in Singapore.', sub: 'Vercel serves the files from its CDN and the API as one serverless function in Singapore.' },
    ],
  },
  {
    id: 'decisions', kind: 'slide', slide: 5, heading: 'Request pipeline and correctness in SQL',
    lines: [
      { show: 'Route chain', say: 'Every route is the same chain. Bad input gets a four hundred. If you cannot see the map, the answer is four oh four, so private maps stay hidden.', sub: 'Every route is the same chain. Bad input gets a 400. If you cannot see the map, the answer is 404, so private maps stay hidden.' },
      { show: 'Permission SQL', say: 'Your role comes from one SQL expression, and a role that is too low gets a four oh three.', sub: 'Your role comes from one SQL expression, and a role that is too low gets a 403.' },
      { show: 'Version-check SQL', say: 'For co-writing, each entry has a version, and the update only matches if it is unchanged, in the same statement as the write. Otherwise the server answers four twelve, with the latest version.', sub: 'For co-writing, each entry has a version, and the update only matches if it is unchanged, in the same statement as the write. Otherwise the server answers 412, with the latest version.' },
    ],
  },
  {
    id: 'login', kind: 'app', user: null, start: '/#/login', heading: 'Demo: log in and home',
    lines: [
      { show: 'Login page with "Continue with Google"', say: 'Now the deployed app. You can register, sign in with Google, or use a username and password.' },
      { show: 'Type alice / password, press Log in', say: "I'll log in as alice, one of the test accounts in the seed data.", do: 'loginAlice' },
      { show: 'Home: Eat and Play cards, "Your maps", tab bar', say: 'The home page lists her maps, with Eat and Play modes, and a tab bar for maps, friends and profile.' },
      { show: 'Click the "Eating in Hung Hom" card', say: "Let's open the shared map, Eating in Hung Hom.", do: 'openSharedMap' },
    ],
  },
  {
    id: 'map', kind: 'app', user: 'alice', start: '/#/maps/2', waitMap: true, heading: 'Demo: the map',
    lines: [
      { show: 'Map with the place list; "you are the owner"', say: 'alice owns this map. bob is an editor, and carol can only view it.' },
      { show: 'Hover down the list: distances 30 m, 240 m…', say: 'The list is the text version of the map, sorted nearest first. The distances come from PostGIS, computed on geography in the same query that loads the places.', do: 'hoverList' },
      { show: 'Click "Hung Hom Cooked Food Centre": the map flies there, popup', say: "Selecting a place flies the map there, and shows the friends' score and entry count.", do: 'selectCookedFood' },
      { show: 'Click the basemap shop "Reactor Cafe"', say: "The basemap's own shops can be tapped too. This cafe isn't on our map yet.", do: 'tapPoi' },
      { show: '"Add to this map" → form already filled → Add place', say: 'Add to this map fills in its name and category from OpenStreetMap.', do: 'addPoi' },
      { show: 'Drag the new point a little to the east', say: 'Dragging the point sends a patch with the new coordinates.', do: 'dragNewPlace' },
      { show: 'Reload the page: the new place is still listed', say: "After a reload it's still here: it's in the database, not just on the screen.", do: 'reloadMap' },
    ],
  },
  {
    id: 'ratings', kind: 'app', user: 'alice', start: '/#/maps/2', waitMap: true, heading: 'Demo: friends-only ratings',
    lines: [
      { show: 'Bottom dock: Friends → Everyone → Friends', say: 'The switch at the bottom changes which ratings the map shows: friends, or the anonymous public average.', do: 'toggleScope' },
      { show: 'Open "Hung Hom Cooked Food Centre"', say: "Let's open the Hung Hom Cooked Food Centre.", do: 'openCookedFood' },
      { show: "\"Friends' average 4.5 · 2 people\"", say: "alice sees four point five from her circle: her own five stars, and bob's four.", do: 'pointFriends' },
      { show: '"Everyone 3.3 · 3 people"', say: "dave rated it one star, but he isn't alice's friend, so he is left out of her score. He still counts in the public average of three point three, without being named.", do: 'pointEveryone' },
      { show: "Scroll to dave's entry: \"Rating visible to friends only\"", say: "On dave's entry, alice only sees that his rating is for his friends.", do: 'scrollToDave' },
    ],
  },
  {
    id: 'aggregates', kind: 'slide', slide: 7, heading: 'Stored averages, kept exact by triggers',
    lines: [
      { show: 'Slide 7: trigger diagram', say: 'Computing those two averages for a whole map was the hardest part.', sub: 'Computing those two averages for a whole map was the hardest part.' },
      { show: 'Diagram arrows', say: "Now two tables store partial results. place ratings keeps one row per place and person, and place public each place's public average. Triggers update them in the same transaction as each write, so they are never stale.", sub: "Now two tables store partial results. place_ratings keeps one row per place and person, and place_public each place's public average. Triggers update them in the same transaction as each write, so they are never stale." },
      { show: 'Advisory lock bullet', say: 'Twin places, the same shop on different maps, share a public average, so each recompute takes an advisory lock per place, in id order: no lost updates, no deadlocks.' },
      { show: 'Terminal: 0.444 vs 0.018 ms; 0 mismatches', say: 'This is a real run on a stress data set. Two thousand random rating changes cost zero point four four milliseconds each with the triggers, and zero point zero two without. Below, both tables are rebuilt from the raw ratings: zero differences.', sub: 'This is a real run on a stress data set. 2,000 random rating changes cost 0.44 ms each with the triggers, and 0.02 ms without. Below, both tables are rebuilt from the raw ratings: 0 differences.' },
    ],
  },
  {
    id: 'entry', kind: 'app', user: 'alice', start: 'newPlace', heading: 'Demo: write and co-author an entry',
    lines: [
      { show: "The new cafe's page → \"Write an entry\"", say: 'Back in the app, alice writes an entry for the new cafe.', do: 'startEntry' },
      { show: 'Type title and text, choose 4 stars', say: 'A title, the date, a few words, and her own rating.', do: 'fillEntry' },
      { show: "Publish → the friends' average shows 4.0", say: "When she publishes, the triggers update the stored figures, and the friends' average shows four at once.", do: 'publishEntry' },
      { show: '"Invite co-author" → Bob Lee → Invite', say: 'She invites bob as a co-author, so he can edit it too.', do: 'inviteBob' },
    ],
  },
  {
    id: 'conflict', kind: 'duo', start: 'newPlace', heading: 'Demo: two people edit the same entry',
    lines: [
      { show: 'alice (left) and bob (right) both press Edit', say: 'Now the version check in action. alice on the left and bob on the right both edit that entry.', do: 'bothEdit' },
      { show: 'bob adds a sentence and saves → version 2', say: 'bob saves first. His save becomes version two.', do: 'bobSaves' },
      { show: 'alice saves from version 1 → "Someone saved this entry first" with both texts', say: 'alice saves from version one. The update matches no row, the server answers four twelve, and Pinty shows both texts side by side instead of overwriting bob.', do: 'aliceConflicts' },
      { show: '"Edit my draft on top of the latest" → merge → Save → version 3', say: 'She merges his sentence into her draft and saves version three. Nothing is lost.', do: 'aliceMerges' },
    ],
  },
  {
    id: 'realtime', kind: 'slide', slide: 6, heading: 'Live together on serverless hosting',
    lines: [
      { show: 'Slide 6', say: 'Real time was the other hard part. A Vercel function cannot hold a WebSocket, so after each write the server publishes a small changed event to Ably, and browsers refetch through the normal, permission-checked API.' },
      { show: 'Pen points bullet', say: 'For drawing, board members get an Ably token to publish pen points straight to each other. The saved strokes stay the source of truth, and if Ably is down, the page falls back to polling.' },
    ],
  },
  {
    id: 'dining', kind: 'duo', start: '/#/places/1', heading: 'Demo: dining session (live)',
    lines: [
      { show: 'alice: "Start a dining session" → tick Bob Lee → Start', say: 'Here it is in a dining session. alice starts one and invites bob.', do: 'startDining' },
      { show: 'bob: banner "… invited you" → Join', say: 'bob joins from a banner.', do: 'bobJoinsDining' },
      { show: 'alice adds "Roast goose rice" → appears for bob; "Live" badge', say: "alice adds a dish. It appears on bob's screen within a second, and the badge shows the connection is live.", do: 'aliceAddsDish' },
      { show: 'bob adds "Milk tea"', say: 'bob adds one too.', do: 'bobAddsDish' },
      { show: 'Both tap stars; averages update in both windows', say: 'Each scores every dish on their own phone, and the averages update on both screens.', do: 'scoreDishes' },
      { show: 'alice: Finish ordering → both give an overall score', say: 'Then each gives the whole meal a score.', do: 'finishDining' },
      { show: 'Save as entry → entry with a dish table and two authors', say: 'Saving turns the session into one entry, with a dish table and both of them as authors.', do: 'saveDining' },
    ],
  },
  {
    id: 'play', kind: 'duo', start: '/#/places/6?mode=play', heading: 'Demo: Play mode and drawing together',
    lines: [
      { show: 'Both at Hung Hom Promenade in Play mode: diaries list', say: 'Play mode shows diaries instead of ratings.' },
      { show: 'Scroll to "Sunset by the harbour" with its drawing', say: "bob's diary has a drawing, and he shared it with everyone on the map.", do: 'showSunset' },
      { show: 'alice: "Draw together" → Bob Lee → Start drawing; bob joins from the banner', say: 'alice starts a shared board, and bob joins.', do: 'startBoard' },
      { show: 'Both draw; the other line appears while drawing', say: "Each sees the other's line while it is being drawn, before the pen lifts.", do: 'drawTogether' },
      { show: 'alice: Save as diary → "Harbour walk" → appears for bob, both as authors', say: 'alice saves it as a diary, with both of them as authors.', do: 'saveBoard' },
    ],
  },
  {
    id: 'privacy', kind: 'app', user: 'dave', start: '/#/places/6?mode=play', heading: 'Demo: who can read a diary',
    lines: [
      { show: 'dave at Hung Hom Promenade, Play mode', say: "Here is dave, who isn't alice's friend." },
      { show: 'Only "Sunset by the harbour" is listed', say: "He sees bob's public diary, but not alice's diaries for friends. The same rule filters the list and the map counts, and a test checks both agree.", do: 'daveScroll' },
    ],
  },
  {
    id: 'timing', kind: 'slide', slide: 8, heading: 'Server-Timing and HTTP caching',
    lines: [
      { show: 'curl: first response headers', say: 'Every API response carries a Server-Timing header. Here the full map spent eighty milliseconds in the database, over three queries.', sub: 'Every API response carries a Server-Timing header. Here the full map spent 80 ms in the database, over 3 queries.' },
      { show: 'Cache-Control and 304', say: 'The same response is marked private, no cache: no shared cache may keep personal data. When the browser sends back the ETag and nothing has changed, the answer is a three oh four with an empty body, so six hundred kilobytes are not sent again.', sub: 'The same response is marked private, no-cache: no shared cache may keep personal data. When the browser sends back the ETag and nothing has changed, the answer is a 304 with an empty body, so 600 KB are not sent again.' },
    ],
  },
  {
    id: 'explain', kind: 'slide', slide: 9, heading: 'EXPLAIN ANALYZE: where the time went',
    lines: [
      { show: 'EXPLAIN: v1.2.5 660 ms', say: 'Then EXPLAIN ANALYZE shows the plan. The original query took six hundred and sixty milliseconds, joining every rating and grouping at the end.', sub: 'Then EXPLAIN ANALYZE shows the plan. The original query took 660 ms, joining every rating and grouping at the end.' },
      { show: 'EXPLAIN: v1.3.0 94 ms', say: 'Now it filters the requested places first, and reads the stored averages with one join: ninety-four milliseconds. A test also fails if the number of queries ever grows with the number of places.', sub: 'Now it filters the requested places first, and reads the stored averages with one join: 94 ms. A test also fails if the number of queries ever grows with the number of places.' },
    ],
  },
  {
    id: 'keyset', kind: 'slide', slide: 10, heading: 'Keyset pagination',
    lines: [
      { show: 'Keyset SQL', say: 'Entries come in pages of twenty. The cursor is the date and id of the last entry, and an index in that order lets the database jump straight there.', sub: 'Entries come in pages of 20. The cursor is the date and id of the last entry, and an index in that order lets the database jump straight there.' },
      { show: 'EXPLAIN: index scan, 1.5 ms', say: 'The plan confirms it: an index scan on the new index, no sort, one and a half milliseconds for page two. Page fifteen costs the same, and a new entry never shifts the next page, as an offset would.', sub: 'The plan confirms it: an index scan on the new index, no sort, 1.5 ms for page 2. Page 15 costs the same, and a new entry never shifts the next page, as an offset would.' },
    ],
  },
  {
    id: 'bundle', kind: 'slide', slide: 11, heading: 'One minified bundle',
    lines: [
      { show: 'npm run build output', say: 'On the client, esbuild bundles twenty-eight modules into one minified, content-hashed file, and the browser tests run against that bundle.', sub: 'On the client, esbuild bundles 28 modules into one minified, content-hashed file, and the browser tests run against that bundle.' },
      { show: 'Slow 4G page loads', say: 'On an emulated slow 4G connection, the login page went from thirty-six requests to seven, and is ready in one point three six seconds instead of two point one four.', sub: 'On an emulated slow 4G connection, the login page went from 36 requests to 7, and is ready in 1.36 seconds instead of 2.14.' },
    ],
  },
  {
    id: 'load', kind: 'slide', slide: 12, heading: 'Load test, same machine',
    lines: [
      { show: 'Both terminals', say: 'Finally, the load test. I ran the original version and the current one on the same machine and the same data.' },
      { show: 'Highlighted numbers', say: 'The full map went from six hundred and thirteen to eighty-six milliseconds, a page of entries from a hundred and fifty-one kilobytes to ten, and with fifty clients at once, throughput rose from nineteen to a hundred and forty-eight requests a second, with no errors.', sub: 'The full map went from 613 to 86 ms, a page of entries from 151 KB to 10, and with 50 clients at once, throughput rose from 19 to 148 requests a second, with no errors.' },
    ],
  },
  {
    id: 'quality', kind: 'slide', slide: 15, heading: 'Testing and quality',
    lines: [
      { show: '"409" and "22" boxes', say: 'Four hundred and nine API tests run against a real PostGIS database, and twenty-two Playwright tests drive real browsers, including two users at once, a phone screen, keyboard-only use, and accessibility checks.', sub: '409 API tests run against a real PostGIS database, and 22 Playwright tests drive real browsers, including two users at once, a phone screen, keyboard-only use, and accessibility checks.' },
      { show: '"91%" and "4" boxes', say: 'Mutation testing catches ninety-one percent of injected bugs, and four CI checks must pass before any merge.', sub: 'Mutation testing catches 91% of injected bugs, and four CI checks must pass before any merge.' },
    ],
  },
  {
    id: 'tests', kind: 'slide', slide: 16, heading: 'Real test runs',
    lines: [
      { show: 'Coverage report and Playwright report', say: "These are today's runs: ninety-eight point four percent statement coverage, and all twenty-two browser tests passed against the bundle, none flaky.", sub: "These are today's runs: 98.4% statement coverage, and all 22 browser tests passed against the bundle, none flaky." },
    ],
  },
  {
    id: 'close', kind: 'slide', slide: 17, heading: 'Limitations, AI use, close',
    lines: [
      { show: 'Limitations column', say: 'Since then, big maps load only the area in view, and a scheduled ping keeps the site warm on weekdays. What remains: cold starts at night, and no photo upload yet.' },
      { show: 'AI-use column', say: 'On AI use: I took the vibe-coding route. Claude Code generated most of the code; I set the scope and design, tested, and reviewed every change, as declared in ai-use dot md.', sub: 'On AI use: I took the vibe-coding route. Claude Code generated most of the code; I set the scope and design, tested, and reviewed every change, as declared in ai-use.md.' },
      { show: '"Thank you"', say: 'Everything, including the performance data, is in my submission. Thank you for watching!' },
    ],
  },
];
