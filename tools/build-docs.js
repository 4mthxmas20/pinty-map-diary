// Builds docs/report/report.pdf, contribution-declaration.pdf and demo/slides.pdf
// from their HTML sources. Uses the Playwright Chromium installed for e2e tests.
// Usage (from repo root): node tools/build-docs.js
//   STUDENT_ID=... node tools/build-docs.js --out DIR   (tools/package-submission.sh)
// The student ID is not kept in the repository. Each <span class="sid">…<!--SID-->…</span>
// in the HTML is filled in from STUDENT_ID, or removed when it is not set. With
// STUDENT_ID the PDFs go to --out only, so they are never committed by mistake.
const fs = require('fs');
const path = require('path');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(__dirname, '..', 'source'), __dirname] }));

const root = path.join(__dirname, '..');
const SID = process.env.STUDENT_ID || '';
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : null;
const out = (rel) => (OUT ? path.join(OUT, path.basename(rel)) : path.join(root, rel));
// The AI model name for the AI-use declaration is filled in the same way from AI_MODEL.
const MODEL = process.env.AI_MODEL || '';
const fill = (html, cls, tag, value) => html.replace(new RegExp(`<span class="${cls}">(.*?)<!--${tag}-->(.*?)</span>`, 'g'), (_, a, b) => (value ? `${a}${value}${b}` : ''));
// SIGNATURE_IMAGE: a PNG/JPEG of the student's signature for the contribution declaration (Canvas copy only).
const SIG = process.env.SIGNATURE_IMAGE ? `<img alt="signature" style="height:30pt" src="data:image/${path.extname(process.env.SIGNATURE_IMAGE).slice(1).replace('jpg', 'jpeg')};base64,${fs.readFileSync(process.env.SIGNATURE_IMAGE).toString('base64')}">` : '';
if ((SID || SIG) && !OUT) { console.error('STUDENT_ID or SIGNATURE_IMAGE is set: give --out DIR outside the repository files'); process.exit(1); }
const withSid = (html) => fill(fill(html, 'sid', 'SID', SID), 'model', 'MODEL', MODEL)
  .replace('<!--SIGNATURE-->', SIG).replace('<!--SIGNED-->', SIG ? '☑' : '☐');
const temps = [];
function built(rel, transform = (h) => h) {
  const src = path.join(root, rel);
  const tmp = path.join(path.dirname(src), `.${path.basename(src, '.html')}.built.html`);
  fs.writeFileSync(tmp, withSid(transform(fs.readFileSync(src, 'utf8'))));
  temps.push(tmp);
  return tmp;
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function endpointTable() {
  const md = fs.readFileSync(path.join(root, 'source', 'README.md'), 'utf8');
  const rows = md.split('\n').filter((l) => /^\| (GET|POST|PUT|PATCH|DELETE)( \/ [A-Z]+)* \|/.test(l));
  const cell = (c) => esc(c.trim().replace(/\\\|/g, '|')).replace(/`([^`]+)`/g, '<code>$1</code>');
  const body = rows.map((l) => {
    const cells = l.replace(/\\\|/g, '\u0000').split('|').slice(1, -1).map((c) => cell(c.replace(/\u0000/g, '\\|')));
    return `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  }).join('\n');
  return { count: rows.length, html: `<table style="font-size:7.8pt"><tr><th style="width:7%">Method</th><th style="width:33%">Path</th><th style="width:14%">Access</th><th>Success / main errors</th></tr>\n${body}</table>` };
}

async function pdf(browser, htmlFile, outFile, opts = {}) {
  const page = await browser.newPage();
  await page.goto('file://' + htmlFile, { waitUntil: 'networkidle' });
  await page.pdf({ path: outFile, printBackground: true, preferCSSPageSize: true, ...opts });
  await page.close();
  console.log('wrote', path.relative(root, outFile));
}

(async () => {
  const { count, html } = endpointTable();
  console.log(`endpoint rows: ${count}`);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const exe = '/opt/pw-browsers/chromium';
  const browser = await chromium.launch(fs.existsSync(exe) ? { executablePath: exe } : {});
  try {
    const footer = '<div style="font-size:7pt;color:#888;width:100%;padding:0 17mm;display:flex;justify-content:space-between;font-family:sans-serif"><span>COMP3421 · Group 2 · Pinty</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>';
    const report = built('docs/report/report.html', (h) => h.replace('<!--ENDPOINTS-->', html));
    await pdf(browser, report, out('report.pdf'), { displayHeaderFooter: true, headerTemplate: '<div></div>', footerTemplate: footer });
    if (fs.existsSync(path.join(root, 'docs/contribution-declaration.html'))) await pdf(browser, built('docs/contribution-declaration.html'), out('contribution-declaration.pdf'));
    if (fs.existsSync(path.join(root, 'demo/slides.html'))) await pdf(browser, built('demo/slides.html'), out('demo/slides.pdf'));
    // Canvas only: the one-page PDF with the link to the public repository (Option A)
    if (OUT) await pdf(browser, built('docs/repository-link.html'), out('repository-link.pdf'));
  } finally {
    await browser.close();
    temps.forEach((t) => fs.unlinkSync(t));
  }
})().catch((e) => { console.error(e); process.exit(1); });
