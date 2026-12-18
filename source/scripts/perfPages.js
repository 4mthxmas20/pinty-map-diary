// Page-load timing in a real browser (Chromium via Playwright): time to first
// byte, first contentful paint, DOM ready, load, and when the page's own data is
// on screen. Each run uses a fresh browser context, so nothing is cached.
// Usage: BASE_URL=https://pinty-pied.vercel.app node scripts/perfPages.js [--runs 5] [--network slow4g] [--out file.json]
// --network slow4g emulates a phone on a slow mobile network (150 ms round trip,
// 1.6 Mbit/s down, 750 kbit/s up, as Lighthouse does), where file count and size matter.
const fs = require('fs');
const { chromium } = require('playwright');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const RUNS = Number(arg('runs', 5));
const OUT = arg('out', null);
const NETWORKS = {
  slow4g: { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
};
const NETWORK = arg('network', null);
if (NETWORK && !NETWORKS[NETWORK]) throw new Error(`--network is one of ${Object.keys(NETWORKS).join(', ')}`);
const PASSWORD = process.env.PERF_PASSWORD || 'Password123!';

// [name, hash route, what "ready" means on that page]
const PAGES = [
  ['Login page', '/#/login', (p) => p.getByLabel('Username').waitFor()],
  ['Home (your maps)', '/#/', (p) => p.getByRole('heading', { name: 'Your maps' }).waitFor()],
  ['Map with places', '/#/maps/2', (p) => p.locator('.place-button').first().waitFor()],
  ['Place page (ratings + entries)', '/#/places/1', (p) => p.locator('article').first().waitFor()],
];

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };

(async () => {
  const exe = process.env.PW_CHROMIUM_PATH || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  const browser = await chromium.launch(exe ? { executablePath: exe } : {});
  // Log in once and reuse the session cookie (the login endpoint is rate limited)
  const login = await browser.newContext();
  const lp = await login.newPage();
  await lp.goto(`${BASE}/#/login`);
  await lp.getByLabel('Username').fill('alice');
  await lp.getByLabel('Password').fill(PASSWORD);
  await lp.getByRole('button', { name: 'Log in' }).click();
  await lp.getByRole('heading', { name: 'Your maps' }).waitFor();
  const state = await login.storageState();
  await login.close();

  const results = [];
  for (const [name, route, ready] of PAGES) {
    const runs = [];
    for (let i = 0; i < RUNS; i += 1) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, storageState: route === '/#/login' ? undefined : state });
      const page = await ctx.newPage();
      if (NETWORK) {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', NETWORKS[NETWORK]);
      }
      let bytes = 0;
      let requests = 0;
      page.on('request', () => { requests += 1; });
      page.on('response', async (r) => { try { bytes += Number(r.headers()['content-length'] || (await r.body()).length); } catch { /* ignore */ } });
      const start = Date.now();
      await page.goto(`${BASE}${route}`, { waitUntil: 'load' });
      await ready(page);
      const readyMs = Date.now() - start;
      const t = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        const api = performance.getEntriesByType('resource').filter((r) => r.name.includes('/api/'));
        return { ttfb: nav.responseStart, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, fcp: fcp ? fcp.startTime : null, apiCalls: api.length };
      });
      runs.push({ ...t, ready: readyMs, kb: bytes / 1024, requests });
      await ctx.close();
    }
    const m = (k) => Math.round(median(runs.map((r) => r[k]).filter((v) => v != null)));
    results.push({ name, route, runs: RUNS, ttfb: m('ttfb'), fcp: m('fcp'), dcl: m('dcl'), load: m('load'), ready: m('ready'), apiCalls: m('apiCalls'), requests: m('requests'), kb: m('kb') });
    process.stdout.write(`  ${name}: ready ${results.at(-1).ready} ms\n`);
  }
  await browser.close();
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ base: BASE, network: NETWORK, date: new Date().toISOString(), results }, null, 1));
  console.log(`\n${BASE} · ${NETWORK || 'no throttling'} · median of ${RUNS} cold loads · ms\n`);
  console.log('| Page | TTFB | First paint | DOM ready | Load | Data on screen | Requests | API calls | KB |\n| --- | --: | --: | --: | --: | --: | --: | --: | --: |');
  for (const r of results) console.log(`| ${r.name} | ${r.ttfb} | ${r.fcp} | ${r.dcl} | ${r.load} | ${r.ready} | ${r.requests} | ${r.apiCalls} | ${Math.round(r.kb)} |`);
})().catch((e) => { console.error(e); process.exit(1); });

