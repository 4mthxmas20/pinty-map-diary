// Prints demo/video/storyboard.md from demo/video/scenes.js. With a build
// directory, the times come from the real recording; without one, from an
// estimate of 2.6 words a second.
// Usage: node tools/video/storyboard.js [BUILD_DIR] > demo/video/storyboard.md
const fs = require('fs');
const path = require('path');
const scenes = require('../../demo/video/scenes.js');

const BUILD = process.argv[2] && path.resolve(process.argv[2]);
const durFile = BUILD && path.join(BUILD, 'audio', 'durations.json');
const durations = durFile && fs.existsSync(durFile) ? JSON.parse(fs.readFileSync(durFile, 'utf8')) : {};
const KIND = { slide: 'Slide', app: 'Browser (desktop)', duo: 'Two browsers: alice | bob', phone: 'Phone (390 px)' };
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

let t = 0;
const out = ['# Video presentation: script and storyboard', '',
  'Pinty · Liu Yiyuan · COMP3421 final project · about 10 minutes', '',
  'Generated from `demo/video/scenes.js` by `tools/video/storyboard.js`. Narration: Kokoro-82M text-to-speech, voice `af_heart`. Subtitles are burned in, and also supplied as a separate `.srt` file.', ''];
for (const [n, s] of scenes.entries()) {
  const tlFile = BUILD && path.join(BUILD, 'scenes', s.id, 'timeline.json');
  const tl = tlFile && fs.existsSync(tlFile) ? JSON.parse(fs.readFileSync(tlFile, 'utf8')) : null;
  out.push(`## ${n + 1}. ${s.heading} (${mmss(t)})`, '', `*Shot:* ${KIND[s.kind]}${s.slide ? ` ${s.slide}` : ''}${s.user ? `, signed in as ${s.user}` : ''}${s.start && s.kind !== 'slide' ? `, starting at \`${s.start === 'newPlace' ? '/#/places/<new café>' : s.start}\`` : ''}`, '',
    '| Time | On screen | Narration |', '| --- | --- | --- |');
  let local = 0.8;
  s.lines.forEach((l, i) => {
    const d = durations[`${s.id}-${i}`] ?? l.say.split(/\s+/).length / 2.6;
    const at = tl ? tl.lines[i].start : local;
    out.push(`| ${mmss(t + at)} | ${l.show.replace(/\|/g, '\\|')} | ${(l.sub || l.say).replace(/\|/g, '\\|')} |`);
    local = at + d + 0.45;
  });
  t += tl ? tl.end : local + 0.55;
  out.push('');
}
out.push(`**Total: about ${mmss(t)}**`, '');
process.stdout.write(out.join('\n'));
