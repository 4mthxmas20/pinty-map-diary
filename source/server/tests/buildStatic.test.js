// The production build: one minified JS bundle and one CSS bundle under a
// content-hashed folder, and an index.html that loads exactly those.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { build } = require('../../scripts/buildStatic');

let out;
let stats;
beforeAll(async () => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'pinty-build-'));
  stats = await build(out);
});
afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

test('index.html loads the two hashed bundles and nothing from client/js or client/css', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  expect(stats.prefix).toMatch(/^assets\/[0-9a-f]{12}$/);
  expect(html).toContain(`<script type="module" src="${stats.prefix}/app.js"></script>`);
  expect(html).toContain(`<link rel="stylesheet" href="${stats.prefix}/app.css">`);
  expect(html).not.toMatch(/(href|src)="(js|css)\//);
  expect(html).not.toContain('modulepreload');
  for (const ref of html.match(/(?<=(href|src)=")assets\/[^"]+/g)) {
    expect(fs.existsSync(path.join(out, ref))).toBe(true);
  }
});

test('the bundles are smaller than the sources they replace', () => {
  expect(stats.js.bundleBytes).toBeLessThan(stats.js.sourceBytes * 0.7);
  expect(stats.css.bundleBytes).toBeLessThan(stats.css.sourceBytes);
  const js = fs.readFileSync(path.join(out, stats.prefix, 'app.js'), 'utf8');
  // one file: no relative imports left to fetch
  expect(js).not.toMatch(/from\s*["']\.\.?\//);
});

test('the same sources give the same hash', async () => {
  const again = fs.mkdtempSync(path.join(os.tmpdir(), 'pinty-build-'));
  try {
    expect((await build(again)).prefix).toBe(stats.prefix);
  } finally {
    fs.rmSync(again, { recursive: true, force: true });
  }
});
