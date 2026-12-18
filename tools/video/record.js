// Records the app scenes of demo/video/scenes.js against a running Pinty.
// Each line's step starts when its narration starts, and the next line waits
// until both the narration and the step have finished, so picture and voice stay
// in sync. Frames come from the Chrome DevTools screencast (sharper than
// Playwright's built-in video), with a drawn cursor so viewers see the clicks.
//
// Usage: BASE_URL=https://… node tools/video/record.js BUILD_DIR [sceneId…]
// Needs BUILD_DIR/audio/durations.json from tts.py. Writes BUILD_DIR/scenes/<id>/.
// Data it creates (a place, entries, a diary) is listed in BUILD_DIR/created.json
// so tools/video/cleanup.js can remove it afterwards.
const fs = require('fs');
const path = require('path');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(__dirname, '..', '..', 'source')] }));
const scenes = require('../../demo/video/scenes.js');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BUILD = path.resolve(process.argv[2] || 'video-build');
const ONLY = process.argv.slice(3);
const durations = JSON.parse(fs.readFileSync(path.join(BUILD, 'audio', 'durations.json'), 'utf8'));
const createdFile = path.join(BUILD, 'created.json');
const created = fs.existsSync(createdFile) ? JSON.parse(fs.readFileSync(createdFile, 'utf8')) : {};
const saveCreated = () => fs.writeFileSync(createdFile, JSON.stringify(created, null, 1));
const PASSWORD = 'Password123!';
const GAP = 0.45;            // silence between lines (s)
const LEAD = 0.8;            // picture before the first line (s)
const TAIL = 1.0;            // picture after the last line (s)
const POLYU = { latitude: 22.3043, longitude: 114.1797 };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now() / 1000;

// A visible cursor and click ripple, drawn in the page (headless shows none)
const cursorScript = () => {
  const make = () => {
    if (document.getElementById('__cursor')) return;
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transition:none;'
      + 'background:url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22"><path d="M2 1l15 9-6.5 1.6L7.4 18z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>') + '") no-repeat;';
    const last = JSON.parse(sessionStorage.getItem('__cursor') || '[-50,-50]');
    c.style.transform = `translate(${last[0]}px,${last[1]}px)`;
    document.documentElement.appendChild(c);
  };
  addEventListener('mousemove', (e) => {
    make();
    document.getElementById('__cursor').style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
    try { sessionStorage.setItem('__cursor', JSON.stringify([e.clientX, e.clientY])); } catch { /* ignore */ }
  }, true);
  addEventListener('mousedown', (e) => {
    const r = document.createElement('div');
    r.style.cssText = `position:fixed;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;`
      + 'background:rgba(214,41,118,.35);z-index:2147483646;pointer-events:none;transition:transform .45s ease-out,opacity .45s ease-out;transform:scale(.3);opacity:1';
    document.documentElement.appendChild(r);
    requestAnimationFrame(() => { r.style.transform = 'scale(1.4)'; r.style.opacity = '0'; });
    setTimeout(() => r.remove(), 600);
  }, true);
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', make); else make();
};
// Keep a handle on the MapLibre map so steps can find basemap shops and points
const mapHook = () => {
  let v;
  Object.defineProperty(window, 'maplibregl', {
    configurable: true,
    get() { return v; },
    set(x) { const O = x.Map; x.Map = class extends O { constructor(o) { super(o); window.__map = this; } }; v = x; },
  });
};

// ---- Pointer helpers: move the cursor visibly, then act ----
const cursor = new WeakMap();
async function moveTo(page, x, y, steps = 18) {
  const [x0, y0] = cursor.get(page) || [x - 120, y + 80];
  for (let i = 1; i <= steps; i += 1) {
    const k = i / steps; const e = k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2;
    await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
    await pause(14);
  }
  cursor.set(page, [x, y]);
}
async function point(page, locator, timeout = 20000) {
  await locator.waitFor({ state: 'visible', timeout });
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  await moveTo(page, b.x + b.width / 2, b.y + b.height / 2);
}
async function click(page, locator) {
  // Retry once: live updates can re-render the element while the cursor travels
  try { await point(page, locator); } catch { await pause(600); await point(page, locator); }
  await pause(180);
  await page.mouse.down(); await pause(60); await page.mouse.up();
  await pause(150);
}
async function type(page, locator, text, delay = 42) {
  await click(page, locator);
  await page.keyboard.press('End');
  await locator.pressSequentially(text, { delay });
}
async function smoothScroll(page, locator, block = 'center') {
  await locator.evaluate((el, b) => el.scrollIntoView({ behavior: 'smooth', block: b }), block);
  await pause(900);
}
async function scrollBy(page, dy, ms = 1200) {
  await page.evaluate(([d, t]) => new Promise((done) => {
    const box = [...document.querySelectorAll('main, .page, body')].find((el) => el.scrollHeight > el.clientHeight + 4) || document.scrollingElement;
    const start = (box === document.body ? document.scrollingElement : box).scrollTop; const t0 = performance.now();
    const el = box === document.body ? document.scrollingElement : box;
    const step = (now) => { const k = Math.min(1, (now - t0) / t); el.scrollTop = start + d * (k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2); if (k < 1) requestAnimationFrame(step); else done(); };
    requestAnimationFrame(step);
  }), [dy, ms]);
}
async function waitMap(page, settle = 2500) {
  await page.locator('.map-container[data-ready="true"]').waitFor({ state: 'attached', timeout: 30000 });
  await page.waitForFunction(() => window.__map && window.__map.areTilesLoaded(), null, { timeout: 15000 }).catch(() => {});
  await pause(settle);
}
const star = (page, label, n) => page.getByRole('radiogroup', { name: label }).getByRole('radio', { name: `${n} of 5` });
async function scribble(page, pts) {
  const box = await page.locator('.sketch-editable canvas').boundingBox();
  const at = ([x, y]) => [box.x + box.width * x, box.y + box.height * y];
  await moveTo(page, ...at(pts[0]));
  await page.mouse.down();
  for (let i = 1; i < pts.length; i += 1) {
    const [a, b] = [pts[i - 1], pts[i]];
    for (let k = 1; k <= 14; k += 1) {
      const p = at([a[0] + ((b[0] - a[0]) * k) / 14, a[1] + ((b[1] - a[1]) * k) / 14]);
      await page.mouse.move(...p); cursor.set(page, p);
      await pause(30);
    }
  }
  await page.mouse.up();
}
async function viaHomeJoin(page) {
  await click(page, page.getByRole('navigation').getByRole('link', { name: 'Home' }));
  const join = page.locator('.dining-banner').getByRole('link', { name: 'Join' });
  await join.waitFor({ timeout: 20000 });
  await pause(700);
  await click(page, join);
}

const ENTRY = { title: 'Iced latte after the lab', body: 'Quiet corner seats and a good iced latte.' };
const BOB_LINE = ' Bob: try the banana bread.';
const ALICE_LINE = ' Alice: perfect for revising.';

// ---- Steps, by name (see `do` in scenes.js). `p` is the page; in duo scenes `a`/`b`.
const steps = {
  async loginAlice({ p }) {
    await type(p, p.getByLabel('Username'), 'alice', 70);
    await type(p, p.getByLabel('Password'), PASSWORD, 50);
    await click(p, p.getByRole('button', { name: 'Log in' }));
    await p.getByRole('heading', { name: 'Your maps' }).waitFor();
  },
  async openSharedMap({ p }) {
    await click(p, p.getByRole('link', { name: /Eating in Hung Hom/ }).first());
    await waitMap(p, 800);
  },
  async hoverList({ p }) {
    for (const el of (await p.locator('.place-button').all()).slice(0, 4)) { await point(p, el); await pause(900); }
  },
  async selectCookedFood({ p }) {
    await click(p, p.locator('.place-button', { hasText: 'Hung Hom Cooked Food Centre' }));
    await pause(2500);
  },
  async tapPoi({ p }, shared) {
    const close = p.locator('.maplibregl-popup-close-button');
    if (await close.count()) await click(p, close);
    // A named café or restaurant on the basemap, not already pinned, clear of the side panel
    const target = await p.evaluate(() => {
      const m = window.__map;
      const layers = ['poi_r1', 'poi_r7', 'poi_r20'].filter((l) => m.getLayer(l));
      const panel = document.querySelector('.map-panel, .map-sidebar, aside')?.getBoundingClientRect();
      const minX = panel ? panel.right + 40 : 480;
      const rect = m.getCanvas().getBoundingClientRect();
      const all = m.queryRenderedFeatures({ layers }).filter((f) => f.properties.name && ['cafe', 'restaurant', 'fast_food'].includes(f.properties.class));
      const scored = all.map((f) => ({ f, xy: m.project(f.geometry.coordinates) }))
        .filter(({ xy }) => xy.x + rect.left > minX && xy.y > 120 && xy.y < rect.height - 160 && xy.x < rect.width - 90)
        .sort((u, v) => (u.f.properties.class === 'cafe' ? 0 : 1) - (v.f.properties.class === 'cafe' ? 0 : 1)
          || Math.hypot(u.xy.x - rect.width / 2, u.xy.y - rect.height / 2) - Math.hypot(v.xy.x - rect.width / 2, v.xy.y - rect.height / 2));
      const pick = scored[0];
      return pick && { name: pick.f.properties.name, x: pick.xy.x + rect.left, y: pick.xy.y + rect.top };
    });
    if (!target) throw new Error('no basemap café in view');
    shared.poi = target.name;
    await moveTo(p, target.x, target.y);
    await pause(200);
    await p.mouse.down(); await p.mouse.up();
    await p.getByRole('button', { name: 'Add to this map' }).waitFor({ timeout: 10000 });
    await pause(1200);
  },
  async addPoi({ p }, shared) {
    await click(p, p.getByRole('button', { name: 'Add to this map' }));
    const name = p.getByLabel('Name');
    await name.waitFor();
    await point(p, name); await pause(1200);
    await point(p, p.getByLabel('Category')); await pause(1000);
    await click(p, p.getByRole('button', { name: 'Add place' }).last());
    await p.getByText(/^Added “/).waitFor();
    const placeName = (await p.getByText(/^Added “/).first().innerText()).replace(/^Added “|”.*$/g, '');
    const places = await p.evaluate(() => fetch('/api/maps/2/places').then((r) => r.json()));
    const f = places.features.find((x) => x.properties.name === placeName);
    shared.newPlace = { id: f.id, name: placeName, coords: f.geometry.coordinates };
    created.place = f.id; saveCreated();
    await pause(800);
  },
  async dragNewPlace({ p }, shared) {
    await p.evaluate((c) => { document.querySelector('.maplibregl-popup-close-button')?.click(); window.__map.easeTo({ center: c, zoom: 16.5, duration: 900 }); }, shared.newPlace.coords);
    await pause(1200);
    const xy = await p.evaluate((c) => { const m = window.__map; const r = m.getCanvas().getBoundingClientRect(); const q = m.project(c); return { x: q.x + r.left, y: q.y + r.top }; }, shared.newPlace.coords);
    await moveTo(p, xy.x, xy.y); await pause(250);
    await p.mouse.down();
    await moveTo(p, xy.x + 70, xy.y + 30, 6);   // each move redraws the map, which is slow without a GPU
    await p.mouse.up();
    await p.getByText(/^Moved “/).waitFor({ timeout: 8000 }).catch(() => console.log('  (no "Moved" toast seen)'));
    await pause(600);
  },
  async reloadMap({ p }, shared) {
    await p.reload();
    await waitMap(p, 800);
    await click(p, p.locator('.place-button', { hasText: shared.newPlace.name }));
    await pause(1500);
  },
  async toggleScope({ p }) {
    const group = p.getByRole('radiogroup', { name: 'Ratings to show' });
    await click(p, group.getByRole('radio', { name: 'Everyone' })); await pause(2600);
    await click(p, group.getByRole('radio', { name: 'Friends' })); await pause(800);
  },
  async openCookedFood({ p }) {
    await click(p, p.locator('.place-button', { hasText: 'Hung Hom Cooked Food Centre' }));
    await pause(600);
    await click(p, p.locator('.maplibregl-popup').getByRole('link', { name: 'View entries' }));
    await p.getByRole('heading', { name: 'Hung Hom Cooked Food Centre' }).waitFor();
  },
  async pointFriends({ p }) { await point(p, p.locator('section', { hasText: 'Friends’ average' }).locator('.score')); },
  async pointEveryone({ p }) { await point(p, p.locator('section', { hasText: 'people on Pinty rated this' }).locator('.score')); },
  async scrollToDave({ p }) {
    const card = p.locator('article', { hasText: 'Not for me' });
    await smoothScroll(p, card);
    await point(p, card.getByText('Rating visible to friends only'));
  },
  async startEntry({ p }) { await click(p, p.getByRole('button', { name: 'Write an entry' })); await p.getByLabel('Title').waitFor(); },
  async fillEntry({ p }) {
    await type(p, p.getByLabel('Title'), ENTRY.title);
    await point(p, p.getByLabel(/Visit date/)); await pause(500);
    await type(p, p.getByLabel('What happened?'), ENTRY.body, 32);
    await click(p, p.getByText('4 ★'));
  },
  async publishEntry({ p }, shared) {
    await click(p, p.getByRole('button', { name: 'Publish entry' }));
    await p.getByRole('heading', { name: ENTRY.title }).waitFor();
    const id = await p.evaluate(async ([pid, t]) => (await (await fetch(`/api/places/${pid}/entries`)).json()).find?.((e) => e.title === t)?.id
      ?? (await (await fetch(`/api/places/${pid}/entries`)).json()).entries?.find((e) => e.title === t)?.id, [shared.newPlace.id, ENTRY.title]);
    created.entries = [...new Set([...(created.entries || []), id].filter(Boolean))]; saveCreated();
    await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await pause(700);
    await point(p, p.locator('.score').first());
  },
  async inviteBob({ p }) {
    const card = p.locator('article', { hasText: ENTRY.title });
    await click(p, card.getByRole('button', { name: 'Invite co-author' }));
    await pause(900);
    await click(p, p.getByRole('dialog').getByRole('button', { name: 'Invite' }));
    await p.getByText('Co-author added').waitFor();
  },
  async bothEdit({ a, b }) {
    for (const q of [a, b]) {
      await click(q, q.locator('article', { hasText: ENTRY.title }).getByRole('button', { name: 'Edit' }));
      await q.getByLabel('Text').waitFor();
    }
  },
  async bobSaves({ b }) {
    await type(b, b.getByLabel('Text'), BOB_LINE);
    await click(b, b.getByRole('button', { name: 'Save' }));
    await b.locator('article', { hasText: 'banana bread' }).getByText(/version 2/).waitFor();
  },
  async aliceConflicts({ a }) {
    await type(a, a.getByLabel('Text'), ALICE_LINE);
    await click(a, a.getByRole('button', { name: 'Save' }));
    await a.getByRole('dialog', { name: 'Someone saved this entry first' }).waitFor();
    await pause(600);
    await point(a, a.getByRole('dialog').getByText(/banana bread/).first());
  },
  async aliceMerges({ a }) {
    await click(a, a.getByRole('dialog').getByRole('button', { name: 'Edit my draft on top of the latest' }));
    await type(a, a.getByLabel('Text'), BOB_LINE);
    await click(a, a.getByRole('button', { name: 'Save' }));
    await a.locator('article', { hasText: 'revising' }).getByText(/version 3/).waitFor();
    await point(a, a.locator('article', { hasText: 'revising' }).getByText(/version 3/));
  },
  async startDining({ a }) {
    await click(a, a.getByRole('button', { name: /Start a dining session/ }));
    await click(a, a.getByRole('checkbox', { name: /Bob Lee/ }));
    await click(a, a.getByRole('button', { name: 'Start', exact: true }));
    await a.getByLabel('Dish name').waitFor();
  },
  async bobJoinsDining({ b }) { await viaHomeJoin(b); await b.getByLabel('Dish name').waitFor(); },
  async aliceAddsDish({ a, b }) {
    await type(a, a.getByLabel('Dish name'), 'Roast goose rice', 55);
    await click(a, a.getByRole('button', { name: 'Add dish' }));
    await b.getByRole('heading', { name: 'Roast goose rice' }).waitFor({ timeout: 15000 });
    await point(a, a.getByText('Live', { exact: true }).first(), 3000).catch(() => {});
  },
  async bobAddsDish({ a, b }) {
    await type(b, b.getByLabel('Dish name'), 'Milk tea', 60);
    await click(b, b.getByRole('button', { name: 'Add dish' }));
    await a.getByRole('heading', { name: 'Milk tea' }).waitFor({ timeout: 15000 });
  },
  async scoreDishes({ a, b }) {
    await Promise.all([
      (async () => { await click(a, star(a, 'Your score for Roast goose rice', 5)); await pause(700); await click(a, star(a, 'Your score for Milk tea', 4)); })(),
      (async () => { await pause(500); await click(b, star(b, 'Your score for Roast goose rice', 4)); await pause(700); await click(b, star(b, 'Your score for Milk tea', 5)); })(),
    ]);
    await b.locator('.dish').getByText('avg 4.5 ★ · 2').first().waitFor({ timeout: 15000 });
    await pause(1200);
  },
  async finishDining({ a, b }) {
    await click(a, a.getByRole('button', { name: 'Finish ordering' }));
    await click(a, a.getByRole('dialog').getByRole('button', { name: 'Finish ordering' }));
    await b.getByText('Your overall score for Hung Hom Cooked Food Centre').waitFor({ timeout: 15000 });
    await click(a, star(a, 'Your overall score', 5));
    await click(b, star(b, 'Your overall score', 4));
    await a.getByText('2 of 2 have scored').waitFor({ timeout: 15000 });
  },
  async saveDining({ a, b }) {
    await click(a, a.getByRole('button', { name: 'Save as entry' }));
    const entry = a.locator('article', { hasText: 'Dinner at Hung Hom Cooked Food Centre' }).first();
    await entry.waitFor();
    const id = await a.evaluate(async () => {
      const r = await (await fetch('/api/places/1/entries')).json();
      const list = Array.isArray(r) ? r : r.entries;
      return list.filter((e) => e.title === 'Dinner at Hung Hom Cooked Food Centre').map((e) => e.id).sort((x, y) => y - x)[0];
    });
    created.entries = [...new Set([...(created.entries || []), id].filter(Boolean))]; saveCreated();
    await smoothScroll(a, entry.getByRole('table'));
    await b.locator('.badge', { hasText: 'Saved' }).waitFor({ timeout: 15000 }).catch(() => {});
    await point(a, entry.getByRole('table'));
  },
  async showSunset({ a, b }) {
    await Promise.all([a, b].map((q) => smoothScroll(q, q.locator('article', { hasText: 'Sunset by the harbour' }))));
    await point(a, a.locator('article', { hasText: 'Sunset by the harbour' }).locator('canvas, svg, img').first()).catch(() => {});
  },
  async startBoard({ a, b }) {
    await a.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await pause(600);
    await click(a, a.getByRole('button', { name: /Draw together/ }));
    await click(a, a.getByRole('checkbox', { name: /Bob Lee/ }));
    await click(a, a.getByRole('button', { name: 'Start drawing' }));
    await a.getByRole('heading', { name: /Drawing together/ }).waitFor();
    await viaHomeJoin(b);
    await b.getByRole('heading', { name: /Drawing together/ }).waitFor();
  },
  async drawTogether({ a, b }) {
    await Promise.all([
      scribble(a, [[0.12, 0.72], [0.3, 0.5], [0.45, 0.62], [0.62, 0.42], [0.8, 0.58], [0.9, 0.5]]),
      (async () => { await pause(400); await scribble(b, [[0.25, 0.25], [0.32, 0.15], [0.42, 0.22], [0.36, 0.33], [0.25, 0.25]]); })(),
    ]);
    await scribble(b, [[0.55, 0.2], [0.7, 0.2]]);
    await pause(1500);
  },
  async saveBoard({ a, b }) {
    await click(a, a.getByRole('button', { name: 'Save as diary' }));
    await type(a, a.getByLabel('Title (optional)'), 'Harbour walk', 60);
    await click(a, a.getByRole('button', { name: 'Save diary' }));
    await a.getByRole('heading', { name: 'Harbour walk' }).waitFor();
    const id = await a.evaluate(async () => {
      const r = await (await fetch('/api/places/6/diaries')).json();
      const list = Array.isArray(r) ? r : r.diaries;
      return list.filter((d) => d.title === 'Harbour walk').map((d) => d.id).sort((x, y) => y - x)[0];
    }).catch(() => null);
    created.diaries = [...new Set([...(created.diaries || []), id].filter(Boolean))]; saveCreated();
    await b.getByRole('heading', { name: 'Harbour walk' }).waitFor({ timeout: 15000 });
  },
  async daveScroll({ p }) { await scrollBy(p, 500, 1800); await point(p, p.getByRole('heading', { name: 'Sunset by the harbour' })); },
  async pointVisibility({ p }) { await smoothScroll(p, p.getByText('Who can see it')); await point(p, p.getByText('you and the friends you invite')); },
  async settingsScroll({ p }) { await smoothScroll(p, p.getByRole('heading', { name: 'Members' }), 'start'); await pause(500); await point(p, p.getByText(/Carol/).first()).catch(() => {}); },
  async phoneMap({ p }) {
    await click(p, p.getByRole('link', { name: /Eating in Hung Hom/ }).first());
    await waitMap(p);
  },
  async phonePlace({ p }) {
    await click(p, p.locator('.place-button').first());
    await pause(1500);
    await click(p, p.locator('.maplibregl-popup').getByRole('link', { name: 'View entries' }));
    await pause(1200);
    await scrollBy(p, 420, 1600);
  },
  async phoneFriends({ p }) { await click(p, p.getByRole('navigation').getByRole('link', { name: 'Friends' })); await pause(1200); },
};

// ---- Screencast capture ----
async function capture(page, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let n = 0;
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = `${String(n += 1).padStart(5, '0')}.jpg`;
    fs.writeFileSync(path.join(dir, file), Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp || now() });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const vp = page.viewportSize();
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 4000, maxHeight: 4000, everyNthFrame: 1 });
  // Nudge a repaint so the first frame arrives at once
  await page.evaluate(() => { document.documentElement.style.outline = '0 solid transparent'; });
  return {
    async stop() {
      await cdp.send('Page.stopScreencast').catch(() => {});
      fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify({ viewport: vp, frames }));
    },
  };
}

const VIEW = {
  app: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2 },
  duo: { viewport: { width: 800, height: 900 }, deviceScaleFactor: 1.2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.25, isMobile: true, hasTouch: false },
};

async function loginState(browser, user) {
  const file = path.join(BUILD, `state-${user}.json`);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/#/login`);
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('heading', { name: 'Your maps' }).waitFor();
  await ctx.storageState({ path: file });
  await ctx.close();
  return file;
}

async function runScene(browser, scene, states, shared) {
  const out = path.join(BUILD, 'scenes', scene.id);
  fs.rmSync(out, { recursive: true, force: true });
  const startUrl = (s) => `${BASE}${s === 'newPlace' ? `/#/places/${shared.newPlace.id}` : s}`;
  const open = async (user) => {
    const ctx = await browser.newContext({
      ...VIEW[scene.kind], geolocation: POLYU, permissions: ['geolocation'],
      storageState: user ? states[user] : undefined,
    });
    await ctx.addInitScript(cursorScript);
    await ctx.addInitScript(mapHook);
    const page = await ctx.newPage();
    await page.goto(startUrl(scene.start));
    if (scene.waitMap) await waitMap(page); else await page.waitForLoadState('networkidle').catch(() => {});
    await pause(1500);
    const vp = page.viewportSize();
    await page.mouse.move(vp.width * 0.62, vp.height * 0.55); cursor.set(page, [vp.width * 0.62, vp.height * 0.55]);
    return { ctx, page };
  };
  const views = scene.kind === 'duo' ? { a: await open('alice'), b: await open('bob') } : { p: await open(scene.user) };
  const pages = Object.fromEntries(Object.entries(views).map(([k, v]) => [k, v.page]));
  const caps = {};
  for (const [k, v] of Object.entries(views)) caps[k] = await capture(v.page, path.join(out, k));
  const t0 = now();
  await pause(LEAD * 1000);
  const lines = [];
  let ready = now();
  try {
    for (const [i, line] of scene.lines.entries()) {
      const wait = ready - now();
      if (wait > 0) await pause(wait * 1000);
      const start = now();
      const dur = durations[`${scene.id}-${i}`];
      lines.push({ i, start: +(start - t0).toFixed(3), dur });
      let stepDone = start;
      if (line.do) {
        if (!steps[line.do]) throw new Error(`no step ${line.do}`);
        await steps[line.do](pages, shared);
        stepDone = now();
      }
      ready = Math.max(start + dur + GAP, stepDone + 0.3);
      process.stdout.write(`  ${scene.id}-${i} ${line.do || ''} ${(stepDone - start).toFixed(1)}s/${dur.toFixed(1)}s\n`);
    }
    const end = ready - GAP + TAIL;
    if (end > now()) await pause((end - now()) * 1000);
  } catch (err) {
    for (const [k, pg] of Object.entries(pages)) await pg.screenshot({ path: path.join(BUILD, `fail-${scene.id}-${k}.png`) }).catch(() => {});
    throw err;
  } finally {
    for (const c of Object.values(caps)) await c.stop();
    for (const v of Object.values(views)) await v.ctx.close();
  }
  const end = now() - t0;
  fs.writeFileSync(path.join(out, 'timeline.json'), JSON.stringify({ t0, end: +end.toFixed(3), lines }, null, 1));
  console.log(`${scene.id}: ${end.toFixed(1)}s`);
}

(async () => {
  const exe = '/opt/pw-browsers/chromium';
  const browser = await chromium.launch(fs.existsSync(exe) ? { executablePath: exe } : {});
  const sharedFile = path.join(BUILD, 'shared.json');
  const shared = fs.existsSync(sharedFile) ? JSON.parse(fs.readFileSync(sharedFile, 'utf8')) : {};
  try {
    const states = {};
    for (const u of ['alice', 'bob', 'dave']) states[u] = await loginState(browser, u);
    for (const scene of scenes) {
      if (scene.kind === 'slide') continue;
      if (ONLY.length && !ONLY.includes(scene.id)) continue;
      await runScene(browser, scene, states, shared);
      fs.writeFileSync(sharedFile, JSON.stringify(shared, null, 1));
    }
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
