// Fills a Pinty deployment with realistic demo data through its public API:
// 25 demo accounts, friendships, 10 shared maps of real Hong Kong places
// (places.json, © OpenStreetMap contributors, ODbL), entries with each author's rating, co-written
// entries, and diaries (some with drawings). Going through the API means the
// same validation, permission checks and triggers as real use.
//
//   BASE_URL=https://pinty-pied.vercel.app node tools/demo-data/seed.js --yes
//
// Safe to re-run: existing accounts log in, existing maps are skipped.
// It leaves what the video narration relies on unchanged: no ratings or twins
// for Hung Hom Cooked Food Centre, no diaries at Hung Hom Promenade, and dave
// stays outside alice's circle of friends.
// Demo accounts use @example.com addresses and the password Password123!.
// Remove everything again (cascades to their maps, entries and diaries):
//   DELETE FROM users WHERE email LIKE '%@example.com';
//   DELETE FROM places WHERE map_id = <Eating in Hung Hom> AND osm_id IS NOT NULL;
const PLACES = require('./places.json');

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const PASSWORD = 'Password123!';
if (!process.argv.includes('--yes')) {
  console.error(`This writes demo data to ${BASE}. Run again with --yes.`);
  process.exit(1);
}

// ---------- deterministic randomness ----------
let seed = 20261218;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

// ---------- HTTP ----------
async function api(cookie, method, path, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
      body: body === undefined ? (method === 'GET' ? undefined : '{}') : JSON.stringify(body),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (res.status >= 500 && attempt < 3) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
    return { status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0] };
  }
}
async function must(cookie, method, path, body, ok = [200, 201]) {
  const r = await api(cookie, method, path, body);
  if (!ok.includes(r.status)) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

// ---------- people ----------
const CORE = [
  ['mei_wong', 'Mei Wong'], ['kenji_lau', 'Kenji Lau'], ['priya_shah', 'Priya Shah'], ['jason_chan', 'Jason Chan'],
  ['sophie_ng', 'Sophie Ng'], ['tommy_ho', 'Tommy Ho'], ['grace_li', 'Grace Li'], ['leo_cheung', 'Leo Cheung'],
  ['ethan_tsang', 'Ethan Tsang'], ['chloe_yip', 'Chloe Yip'], ['ryan_kwok', 'Ryan Kwok'], ['natalie_fung', 'Natalie Fung'],
];
const LIGHT = [
  ['ivy_lam', 'Ivy Lam'], ['marcus_tang', 'Marcus Tang'], ['hannah_poon', 'Hannah Poon'], ['felix_mak', 'Felix Mak'],
  ['zoe_leung', 'Zoe Leung'], ['aaron_siu', 'Aaron Siu'], ['bella_choi', 'Bella Choi'], ['daniel_yu', 'Daniel Yu'],
  ['emily_tse', 'Emily Tse'], ['kevin_lo', 'Kevin Lo'], ['olivia_wan', 'Olivia Wan'], ['samuel_ip', 'Samuel Ip'], ['wing_chow', 'Wing Chow'],
];
const SEED_USERS = ['alice', 'bob', 'carol', 'dave'];

const FRIENDS = [
  ['alice', 'mei_wong'], ['alice', 'kenji_lau'], ['alice', 'priya_shah'], ['alice', 'jason_chan'], ['alice', 'sophie_ng'], ['alice', 'grace_li'],
  ['bob', 'jason_chan'], ['bob', 'ethan_tsang'], ['bob', 'chloe_yip'], ['bob', 'mei_wong'],
  ['carol', 'priya_shah'], ['carol', 'grace_li'], ['dave', 'ryan_kwok'], ['dave', 'natalie_fung'],
  ['mei_wong', 'jason_chan'], ['mei_wong', 'priya_shah'], ['mei_wong', 'sophie_ng'], ['mei_wong', 'kenji_lau'],
  ['kenji_lau', 'tommy_ho'], ['kenji_lau', 'leo_cheung'], ['priya_shah', 'grace_li'], ['priya_shah', 'chloe_yip'],
  ['priya_shah', 'natalie_fung'], ['jason_chan', 'ethan_tsang'], ['jason_chan', 'chloe_yip'], ['tommy_ho', 'leo_cheung'],
  ['tommy_ho', 'ryan_kwok'], ['grace_li', 'natalie_fung'], ['ethan_tsang', 'chloe_yip'], ['ryan_kwok', 'natalie_fung'],
  ['sophie_ng', 'grace_li'], ['leo_cheung', 'ethan_tsang'],
];

// ---------- maps ----------
const inHungHom = (p) => p.lng > 114.18;
const inTst = (p) => p.lat < 22.3035 && p.lng < 114.178;
const inYmt = (p) => p.lat >= 22.3035 && p.lng < 114.178;
const awayFromCfc = (p) => p.dCFC > 600;
const asian = (p) => /chinese|cantonese|dim_sum|noodle|hong_kong|japanese|ramen|korean|thai|vietnamese|asian|sushi/.test(p.cuisine);
const MAPS = [
  { owner: 'alice', name: 'Eating in Hung Hom', existing: true, n: 14, filter: (p) => inHungHom(p) && awayFromCfc(p) && p.kind !== 'cafe',
    members: [['mei_wong', 'editor'], ['kenji_lau', 'editor']], writers: ['alice', 'bob', 'mei_wong', 'kenji_lau'] },
  { owner: 'mei_wong', name: 'Tsim Sha Tsui date nights', description: 'Somewhere nice after a long week.', color: '#D62976', icon: '🌃', n: 16, filter: (p) => inTst(p) && p.kind === 'restaurant',
    members: [['alice', 'editor'], ['jason_chan', 'editor'], ['priya_shah', 'viewer']] },
  { owner: 'kenji_lau', name: 'Jordan & Yau Ma Tei street food', description: 'Cheap, fast and open late.', color: '#FA7E1E', icon: '🥢', n: 16, filter: (p) => inYmt(p) && p.kind !== 'cafe',
    members: [['alice', 'editor'], ['tommy_ho', 'editor'], ['leo_cheung', 'editor']] },
  { owner: 'priya_shah', name: 'Cafés to study in', description: 'Wi-Fi, sockets and no one rushing you out.', color: '#7B2FBE', icon: '📚', n: 14, filter: (p) => p.kind === 'cafe' && awayFromCfc(p),
    members: [['alice', 'editor'], ['grace_li', 'editor'], ['chloe_yip', 'editor']] },
  { owner: 'jason_chan', name: 'Cheap eats near PolyU', description: 'Under $80 and within a walk of campus.', color: '#2E86AB', icon: '🍜', n: 12, twinsOf: 0, filter: (p) => inHungHom(p) && awayFromCfc(p) && p.kind !== 'cafe',
    members: [['bob', 'editor'], ['ethan_tsang', 'editor'], ['alice', 'viewer']] },
  { owner: 'sophie_ng', name: 'Sweet tooth', description: 'Desserts, cakes and the odd milk tea.', color: '#F4A261', icon: '🍰', n: 10, filter: (p) => /dessert|cake|ice_cream|bubble_tea|coffee|bakery/.test(p.cuisine) || p.kind === 'cafe',
    members: [['alice', 'editor'], ['mei_wong', 'editor']] },
  { owner: 'tommy_ho', name: 'Late-night eats', description: 'Still open after the last MTR.', color: '#264653', icon: '🌙', n: 10, filter: (p) => p.kind !== 'cafe' && !inHungHom(p),
    members: [['kenji_lau', 'editor'], ['leo_cheung', 'editor'], ['ryan_kwok', 'viewer']] },
  { owner: 'grace_li', name: 'Family dinners', description: 'Big round tables, dishes to share.', color: '#2A9D8F', icon: '🥟', n: 10, filter: (p) => asian(p) && !inHungHom(p),
    members: [['priya_shah', 'editor'], ['natalie_fung', 'editor']] },
  { owner: 'ethan_tsang', name: "Hall mates' list", description: 'Where the hall goes after meetings.', color: '#E76F51', icon: '🏠', n: 10, filter: (p) => inHungHom(p) && awayFromCfc(p),
    members: [['bob', 'editor'], ['chloe_yip', 'editor'], ['jason_chan', 'editor']] },
  { owner: 'ryan_kwok', name: 'Ramen and noodle run', description: 'Slurping our way through Kowloon.', color: '#B5179E', icon: '🍥', n: 8, filter: (p) => /ramen|noodle|japanese/.test(p.cuisine),
    members: [['dave', 'editor'], ['natalie_fung', 'editor']] },
];

// ---------- words ----------
const DISHES = {
  chinese: ['roast goose rice', 'char siu', 'wonton noodles', 'beef brisket noodles', 'steamed fish', 'claypot rice', 'sweet and sour pork', 'har gow', 'siu mai', 'egg tarts', 'milk tea', 'pineapple bun', 'congee'],
  japanese: ['tonkotsu ramen', 'katsu curry', 'salmon don', 'gyoza', 'udon', 'tempura set', 'sushi platter', 'matcha latte'],
  western: ['steak frites', 'burger', 'carbonara', 'margherita pizza', 'fish and chips', 'Caesar salad', 'mushroom risotto', 'brownie'],
  cafe: ['flat white', 'iced latte', 'cheesecake', 'croissant', 'avocado toast', 'banana bread', 'hojicha latte', 'scones'],
  asian: ['pad thai', 'green curry', 'pho', 'bibimbap', 'laksa', 'Hainanese chicken rice', 'satay'],
};
const dishesFor = (p) => (p.kind === 'cafe' || /coffee|cake|dessert/.test(p.cuisine)) ? DISHES.cafe
  : /japanese|ramen|sushi|udon/.test(p.cuisine) ? DISHES.japanese
    : /thai|vietnamese|korean|malaysian|indonesian|indian|asian|singapore/.test(p.cuisine) ? DISHES.asian
      : /burger|pizza|italian|american|steak|french|british|western|german|swiss|bavarian|spanish|mexican/.test(p.cuisine) ? DISHES.western
        : DISHES.chinese;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const TITLES = {
  5: ['The {d} is the best I have had in Kowloon', 'Coming back for the {d}', '{D}, no notes', 'Worth the queue for the {d}'],
  4: ['Solid {d} after class', 'Good {d}, friendly staff', '{D} hit the spot', 'Nice find for {d}'],
  3: ['Okay {d}, nothing special', 'Decent {d} but slow service', '{D} was fine', 'Average night, {d} was alright'],
  2: ['{D} was a letdown', 'Overpriced {d}', 'Would skip the {d}'],
  1: ['Cold {d} and a long wait', 'Not again: the {d}'],
};
const LINES = {
  good: ['Portions are generous and the price is fair for the area.', 'We got a table within ten minutes on a weekday night.', 'Staff remembered us from last time.', 'Quiet enough to talk, which is rare around here.', 'The sauce is the reason to come.', 'Shared everything family style and still had leftovers.', 'Cash and Octopus only, so come prepared.'],
  mid: ['Busy at lunch, better after 2 pm.', 'The menu is long; stick to the house specials.', 'Seats are tight but turnover is quick.', 'Air con was a bit much, bring a jacket.', 'Fine for a quick bite before the MTR.'],
  bad: ['Waited 40 minutes even with a booking.', 'Tasted reheated.', 'The bill came with a service charge we did not expect.', 'Too salty for me.'],
};
function entryText(p, rating) {
  const d = pick(dishesFor(p));
  const title = pick(TITLES[rating]).replace('{d}', d).replace('{D}', cap(d)).slice(0, 100);
  const pool = rating >= 4 ? LINES.good : rating === 3 ? LINES.mid : LINES.bad;
  const body = shuffle(pool).slice(0, int(1, 3)).join(' ');
  return { title, body };
}
const DIARY = [
  ['Rainy evening', 'Ran in from the rain and stayed for two hours. The window seat is the best spot.'],
  ['Exam week fuel', 'Third visit this week. Notes spread over the table, nobody minded.'],
  ['Birthday dinner', 'Surprised her with a cake from the bakery next door. The staff sang along.'],
  ['First time here', 'Walked past it a hundred times and finally went in.'],
  ['After the harbour walk', 'Legs tired, phone dead, best noodles of the month.'],
  ['Catching up', 'Two years since we last met. Talked until they stacked the chairs.'],
  ['Sketch of the counter', 'Drew the counter while waiting for our order.'],
  ['Late shift snack', 'Open until 2 am, which saved me tonight.'],
];
function drawing() {
  const strokes = [];
  const color = pick(['#d62976', '#7b2fbe', '#fa7e1e', '#2e86ab', '#2a9d8f']);
  const cx = int(3000, 7000); const cy = int(3000, 6000); const r = int(900, 1600);
  strokes.push({ c: color, w: 60, p: Array.from({ length: 41 }, (_, i) => [Math.round(cx + r * Math.cos(i / 40 * 2 * Math.PI)), Math.round(cy + r * Math.sin(i / 40 * 2 * Math.PI))]) });
  for (let k = 0; k < 3; k++) {
    const x0 = cx - r + int(200, 2 * r - 200);
    strokes.push({ c: '#8a8a8a', w: 40, p: Array.from({ length: 12 }, (_, i) => [x0 + Math.round(150 * Math.sin(i / 2)), Math.max(0, cy - r - 200 - i * 120)]) });
  }
  strokes.push({ c: '#1c1b22', w: 50, p: [[cx - r - 600, cy + r + 300], [cx + r + 600, cy + r + 300]] });
  return strokes;
}
const date = () => { const d = new Date(Date.UTC(2026, 7, 1) + int(0, 135) * 86400000); return d.toISOString().slice(0, 10); };

// ---------- run ----------
const sessions = {};
const ids = {};
async function login(username, displayName) {
  let r = await api(null, 'POST', '/auth/login', { username, password: PASSWORD });
  if (r.status !== 200 && displayName) {
    r = await api(null, 'POST', '/auth/register', { username, displayName, email: `${username.replace('_', '.')}@example.com`, password: PASSWORD });
  }
  if (![200, 201].includes(r.status)) throw new Error(`login ${username}: ${r.status} ${JSON.stringify(r.data)}`);
  sessions[username] = r.cookie; ids[username] = r.data.user.id;
}
const as = (u) => sessions[u];

async function befriend(a, b) {
  const r = await api(as(a), 'POST', '/friends/requests', { username: b });
  if (r.status === 201) await must(as(b), 'POST', `/friends/requests/${ids[a]}/accept`);
  else if (r.status !== 409) throw new Error(`friend ${a}→${b}: ${r.status} ${JSON.stringify(r.data)}`);
}

let counts = { places: 0, entries: 0, coauthored: 0, diaries: 0 };
const usedOsm = new Set();
const mapPlaces = [];

async function fillMap(m, i) {
  const all = (await must(as(m.owner), 'GET', '/maps')).maps;
  let map = all.find((x) => x.title === m.name && x.myRole === 'owner');
  if (map && (!m.existing || map.placeCount > 9)) {
    console.log(`skip ${m.name} (already filled)`);
    mapPlaces[i] = (await must(as(m.owner), 'GET', `/maps/${map.id}/places`)).features
      .map((f) => PLACES.find((p) => p.osmId === Number(f.properties.osmId))).filter(Boolean);
    return;
  }
  if (!map) map = (await must(as(m.owner), 'POST', '/maps', { title: m.name, description: m.description, visibility: 'shared', color: m.color, icon: m.icon })).map;
  const current = await must(as(m.owner), 'GET', `/maps/${map.id}/members`);
  for (const [u, role] of m.members) {
    if (!current.members.some((x) => x.id === ids[u])) await must(as(m.owner), 'POST', `/maps/${map.id}/members`, { userId: ids[u], role });
  }
  const writers = m.writers || [m.owner, ...m.members.filter(([, r]) => r === 'editor').map(([u]) => u)];
  // Places: a twin map reuses some of the base map's OSM places so public averages build up
  let candidates = shuffle(PLACES.filter(m.filter).filter((p) => !usedOsm.has(p.osmId) || m.twinsOf !== undefined));
  if (m.twinsOf !== undefined) {
    const twins = (mapPlaces[m.twinsOf] || []).slice(0, Math.ceil(m.n / 2));
    candidates = [...twins, ...candidates.filter((p) => !twins.includes(p))];
  }
  const chosen = candidates.slice(0, m.n);
  mapPlaces[i] = chosen;
  for (const p of chosen) {
    usedOsm.add(p.osmId);
    const adder = pick(writers);
    const f = await must(as(adder), 'POST', `/maps/${map.id}/places`, { name: p.name, category: p.category, lng: p.lng, lat: p.lat, osmId: p.osmId });
    counts.places++;
    const quality = 2.2 + rnd() * 2.6;
    const n = int(1, rnd() < 0.3 ? 6 : 3);
    for (const author of shuffle(writers).slice(0, n)) {
      const rating = Math.max(1, Math.min(5, Math.round(quality + (rnd() - 0.5) * 1.6)));
      const { title, body } = entryText(p, rating);
      const { entry } = await must(as(author), 'POST', `/places/${f.id}/entries`, { visitDate: date(), title, body, rating });
      counts.entries++;
      if (rnd() < 0.25) {
        const co = pick(writers.filter((w) => w !== author));
        if (co) {
          const r = await api(as(author), 'POST', `/entries/${entry.id}/authors`, { userId: ids[co] });
          if (r.status === 201) {
            await must(as(co), 'PUT', `/entries/${entry.id}/authors/me/rating`, { rating: Math.max(1, Math.min(5, rating + int(-1, 1))) });
            counts.coauthored++;
          }
        }
      }
    }
    if (!m.existing && rnd() < 0.35) {
      const [title, text] = pick(DIARY);
      const author = pick(writers);
      await must(as(author), 'POST', `/places/${f.id}/diaries`, {
        title, body: text, visibility: pick(['map', 'map', 'friends', 'private']), ...(rnd() < 0.4 && { drawing: drawing() }),
      });
      counts.diaries++;
    }
  }
  console.log(`${m.name}: ${chosen.length} places`);
}

(async () => {
  for (const u of SEED_USERS) await login(u);
  for (const [u, n] of [...CORE, ...LIGHT]) await login(u, n);
  console.log(`accounts: ${Object.keys(ids).length}`);
  // Light users befriend a few core users and join one of their maps as editors
  const extraMembers = {};
  for (const [u] of LIGHT) {
    const pals = shuffle(CORE.map(([c]) => c)).slice(0, int(2, 4));
    for (const c of pals) FRIENDS.push([u, c]);
    const host = MAPS.find((m) => m.owner === pals[0] && !m.existing);
    if (host) (extraMembers[host.name] ||= []).push([u, 'editor']);
  }
  for (const [a, b] of FRIENDS) await befriend(a, b);
  console.log(`friendships: ${FRIENDS.length}`);
  for (const m of MAPS) m.members.push(...(extraMembers[m.name] || []));
  // Base map first (twins refer to it), then the rest a few at a time
  await fillMap(MAPS[0], 0);
  const rest = MAPS.slice(1).map((m, k) => [m, k + 1]);
  for (let k = 0; k < rest.length; k += 3) await Promise.all(rest.slice(k, k + 3).map(([m, i]) => fillMap(m, i)));
  console.log(counts);
})().catch((e) => { console.error(e.message); process.exit(1); });
