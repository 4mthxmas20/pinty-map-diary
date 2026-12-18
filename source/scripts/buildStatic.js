// Builds dist/ for the CDN (Vercel). esbuild bundles the ES modules from
// client/js/main.js into one minified app.js, and the three stylesheets into one
// minified app.css. Both go under assets/<content hash>/, so they can be cached
// forever; a new deploy changes the hash, so browsers never mix old and new code.
// index.html is rewritten to load the two bundles instead of 27 modules and
// three stylesheets. client/ itself is untouched, so local development and the
// Docker image still serve the readable source files.
//
// Usage: node scripts/buildStatic.js [outDir]   (default dist/)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const CLIENT = path.join(ROOT, 'client');
const STYLESHEETS = ['css/base.css', 'css/layout.css', 'css/components.css'];
// Browsers that support ES modules and the CSS the app already uses
const TARGET = ['es2020', 'chrome100', 'firefox100', 'safari15'];

async function bundle(options) {
  const result = await esbuild.build({
    bundle: true, minify: true, write: false, legalComments: 'none', target: TARGET, logLevel: 'silent', ...options,
  });
  return result.outputFiles[0].text;
}

const sizeOf = (files) => files.reduce((n, f) => n + fs.statSync(path.join(CLIENT, f)).size, 0);
const jsFiles = (dir = 'js') => fs.readdirSync(path.join(CLIENT, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? jsFiles(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

async function build(outDir = path.join(ROOT, 'dist')) {
  const js = await bundle({ entryPoints: [path.join(CLIENT, 'js/main.js')], format: 'esm' });
  const css = await bundle({
    stdin: { contents: STYLESHEETS.map((f) => `@import "./${f}";`).join('\n'), resolveDir: CLIENT, loader: 'css' },
    loader: { '.css': 'css' },
  });
  const version = crypto.createHash('sha256').update(js).update('\0').update(css).digest('hex').slice(0, 12);
  const prefix = `assets/${version}`;

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, prefix), { recursive: true });
  fs.writeFileSync(path.join(outDir, prefix, 'app.js'), js);
  fs.writeFileSync(path.join(outDir, prefix, 'app.css'), css);

  let html = fs.readFileSync(path.join(CLIENT, 'index.html'), 'utf8');
  const before = html;
  html = html
    // the bundle replaces the module list, so the preload hints go
    .replace(/^\s*<!-- Fetch every module at once[^\n]*\n/m, '')
    .replace(/^\s*<link rel="modulepreload" href="js\/[^"]+">\n/gm, '')
    .replace(/^\s*<link rel="stylesheet" href="css\/(?!base\.css)[^"]+">\n/gm, '')
    .replace('<link rel="stylesheet" href="css/base.css">', `<link rel="stylesheet" href="${prefix}/app.css">`)
    .replace('<script type="module" src="js/main.js"></script>', `<script type="module" src="${prefix}/app.js"></script>`);
  if (html === before || /(href|src)="(js|css)\//.test(html)) {
    throw new Error('index.html still points at client/js or client/css; update scripts/buildStatic.js');
  }
  fs.writeFileSync(path.join(outDir, 'index.html'), html);

  const sources = jsFiles();
  const stats = {
    prefix,
    js: { files: sources.length, sourceBytes: sizeOf(sources), bundleBytes: Buffer.byteLength(js) },
    css: { files: STYLESHEETS.length, sourceBytes: sizeOf(STYLESHEETS), bundleBytes: Buffer.byteLength(css) },
  };
  console.log(`Static build: ${path.relative(ROOT, outDir) || '.'}/${prefix}/ · `
    + `JS ${stats.js.files} files ${(stats.js.sourceBytes / 1024).toFixed(1)} KB → ${(stats.js.bundleBytes / 1024).toFixed(1)} KB · `
    + `CSS ${stats.css.files} files ${(stats.css.sourceBytes / 1024).toFixed(1)} KB → ${(stats.css.bundleBytes / 1024).toFixed(1)} KB`);
  return stats;
}

if (require.main === module) {
  build(process.argv[2] && path.resolve(process.argv[2])).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { build };
