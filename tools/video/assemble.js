// Builds the final video from the slides, the recorded scenes and the narration.
// Usage: node tools/video/assemble.js BUILD_DIR OUT.mp4 [sceneId…]
// (with scene ids it builds a preview of just those scenes)
// Layout: each scene sits in a 1728×972 frame on a dark 1920×1080 canvas; the
// band below it holds the subtitles, so they never cover the app.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(__dirname, '..', '..', 'source')] }));
const scenes = require('../../demo/video/scenes.js');

const BUILD = path.resolve(process.argv[2] || 'video-build');
const OUT = path.resolve(process.argv[3] || path.join(BUILD, 'pinty.mp4'));
const ONLY = process.argv.slice(4);
const W = 1920; const H = 1080; const CW = 1728; const CH = 972; const CX = (W - CW) / 2; const CY = 10;
const BG = '0x17151c';
const FPS = 30;
const GAP = 0.45; const LEAD = 0.8; const TAIL = 1.0;
const durations = JSON.parse(fs.readFileSync(path.join(BUILD, 'audio', 'durations.json'), 'utf8'));
const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
const work = path.join(BUILD, 'work');
fs.mkdirSync(work, { recursive: true });

async function renderSlides() {
  const exe = '/opt/pw-browsers/chromium';
  const browser = await chromium.launch(fs.existsSync(exe) ? { executablePath: exe } : {});
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.35 });
  await page.goto(`file://${path.join(__dirname, '..', '..', 'demo', 'slides.html')}`);
  // Video-only wording: the slides were written for a live talk
  await page.evaluate((sid) => {
    // The student ID is not kept in the repository: fill it in, or drop the span
    document.querySelectorAll('.sid').forEach((el) => { if (sid) el.textContent = ` · ${sid}`; else el.remove(); });
    const s = document.querySelectorAll('.s');
    const note = document.createElement('p');
    note.className = 'muted'; note.style.fontSize = '13pt'; note.style.marginTop = '10mm';
    note.textContent = 'Video presentation · narration by an AI text-to-speech voice (Kokoro-82M), script by the student';
    s[0].appendChild(note);
    s[s.length - 1].querySelectorAll('p b').forEach((b) => { if (/Questions/.test(b.textContent)) b.textContent = 'Thank you for watching'; });
  }, process.env.STUDENT_ID || '');
  const slides = await page.locator('.s').all();
  for (const [i, el] of slides.entries()) await el.screenshot({ path: path.join(work, `slide-${i + 1}.png`) });
  await browser.close();
}

// Timeline for slide scenes: lines one after another, as the recorder would
function slideTimeline(scene) {
  let t = LEAD; const lines = [];
  scene.lines.forEach((l, i) => { const dur = durations[`${scene.id}-${i}`]; lines.push({ i, start: t, dur }); t += dur + GAP; });
  return { end: t - GAP + TAIL, lines };
}

// Frames (with wall-clock times) → constant-rate video of exactly `end` seconds
function framesToVideo(dir, t0, end, out, filter) {
  const { frames } = JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8'));
  const list = [];
  const usable = frames.filter((f, k) => k === frames.length - 1 || frames[k + 1].t > t0);
  usable.forEach((f, k) => {
    const from = Math.max(0, f.t - t0);
    const to = k + 1 < usable.length ? Math.min(end, usable[k + 1].t - t0) : end;
    if (to > from) list.push(`file '${path.join(dir, f.file)}'\nduration ${(to - from).toFixed(4)}`);
  });
  list.push(`file '${path.join(dir, usable[usable.length - 1].file)}'`);
  const txt = path.join(dir, 'concat.txt');
  fs.writeFileSync(txt, list.join('\n'));
  ff(['-f', 'concat', '-safe', '0', '-i', txt, '-vf', `${filter},fps=${FPS},format=yuv420p`, '-t', end.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', out]);
}

function sceneVideo(scene, tl, out) {
  const box = `pad=${W}:${H}:${CX}:${CY}:color=${BG}`;
  if (scene.kind === 'slide') {
    ff(['-loop', '1', '-framerate', String(FPS), '-i', path.join(work, `slide-${scene.slide}.png`), '-t', tl.end.toFixed(3),
      '-vf', `scale=${CW}:${CH},${box},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', out]);
    return;
  }
  const dir = path.join(BUILD, 'scenes', scene.id);
  if (scene.kind === 'app') {
    framesToVideo(path.join(dir, 'p'), tl.t0, tl.end, out, `scale=${CW}:${CH}:flags=lanczos,${box}`);
  } else if (scene.kind === 'duo') {
    const half = (CW - 8) / 2;
    framesToVideo(path.join(dir, 'a'), tl.t0, tl.end, path.join(work, `${scene.id}-a.mp4`), `scale=${half}:${CH}:flags=lanczos`);
    framesToVideo(path.join(dir, 'b'), tl.t0, tl.end, path.join(work, `${scene.id}-b.mp4`), `scale=${half}:${CH}:flags=lanczos`);
    const label = (t, x) => `drawtext=fontfile=/usr/share/fonts/opentype/inter/Inter-SemiBold.otf:text='${t}':x=${x}:y=${CY + CH - 46}:fontsize=26:fontcolor=white:box=1:boxcolor=0x17151cCC:boxborderw=10`;
    ff(['-i', path.join(work, `${scene.id}-a.mp4`), '-i', path.join(work, `${scene.id}-b.mp4`), '-filter_complex',
      `[0:v][1:v]hstack,pad=${CW}:${CH}:0:0:color=${BG}[s];[s]${box}[p];[p]drawbox=x=${CX + half}:y=${CY}:w=8:h=${CH}:color=${BG}:t=fill,${label('alice', CX + 20)},${label('bob', CX + half + 28)},format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', out]);
  } else if (scene.kind === 'phone') {
    const ph = CH - 40; const pw = Math.round((ph * 390) / 844 / 2) * 2;
    framesToVideo(path.join(dir, 'p'), tl.t0, tl.end, path.join(work, `${scene.id}-p.mp4`), `scale=${pw}:${ph}:flags=lanczos`);
    const x = CX + Math.round((CW - pw) / 2) - 330; const y = CY + 20;
    const text = (t, yy, size, font) => `drawtext=fontfile=/usr/share/fonts/opentype/inter/${font}:text='${t}':x=${x + pw + 90}:y=${yy}:fontsize=${size}:fontcolor=white`;
    ff(['-f', 'lavfi', '-i', `color=c=${BG}:s=${W}x${H}:r=${FPS}:d=${tl.end.toFixed(3)}`, '-i', path.join(work, `${scene.id}-p.mp4`), '-filter_complex',
      `[0:v]drawbox=x=${x - 14}:y=${y - 14}:w=${pw + 28}:h=${ph + 28}:color=0x2b2833:t=fill[bg];[bg][1:v]overlay=${x}:${y}[v];[v]${text('On a phone', 380, 56, 'Inter-Bold.otf')},${text('390 × 844 px · Chromium', 460, 30, 'Inter-Regular.otf')},format=yuv420p`,
      '-t', tl.end.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', out]);
  }
}

function sceneAudio(scene, tl, out) {
  const inputs = []; const parts = [];
  tl.lines.forEach((l, k) => {
    inputs.push('-i', path.join(BUILD, 'audio', `${scene.id}-${l.i}.wav`));
    const ms = Math.round(l.start * 1000);
    parts.push(`[${k}:a]aresample=48000,adelay=${ms}:all=1[a${k}]`);
  });
  const mix = `${parts.join(';')};${tl.lines.map((_, k) => `[a${k}]`).join('')}amix=inputs=${tl.lines.length}:normalize=0,apad,atrim=0:${tl.end.toFixed(3)},aformat=sample_rates=48000:channel_layouts=stereo[out]`;
  ff([...inputs, '-filter_complex', mix, '-map', '[out]', '-c:a', 'pcm_s16le', out]);
}

// Subtitles: each line split into one-line chunks, timed by length
function chunks(text, max = 82) {
  const words = text.split(' '); const out = []; let cur = '';
  for (const w of words) {
    if ((`${cur} ${w}`).trim().length > max || (/[.!?;:]$/.test(cur) && cur.length > 30)) { out.push(cur.trim()); cur = ''; }
    cur += ` ${w}`;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const stamp = (t) => { const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); const s = t % 60; return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const srtStamp = (t) => { const ms = Math.round(t * 1000); const h = Math.floor(ms / 3600000); const m = Math.floor((ms % 3600000) / 60000); const s = Math.floor((ms % 60000) / 1000); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };

(async () => {
  await renderSlides();
  const chosen = scenes.filter((s) => !ONLY.length || ONLY.includes(s.id));
  let offset = 0; const cues = []; const parts = [];
  for (const scene of chosen) {
    const tl = scene.kind === 'slide' ? slideTimeline(scene) : JSON.parse(fs.readFileSync(path.join(BUILD, 'scenes', scene.id, 'timeline.json'), 'utf8'));
    const v = path.join(work, `${scene.id}.mp4`); const a = path.join(work, `${scene.id}.wav`);
    sceneVideo(scene, tl, v); sceneAudio(scene, tl, a);
    for (const l of tl.lines) {
      const line = scene.lines[l.i]; const text = line.sub || line.say;
      const cs = chunks(text); const total = cs.reduce((n, c) => n + c.length, 0);
      let t = offset + l.start;
      for (const c of cs) { const d = (l.dur * c.length) / total; cues.push({ from: t, to: t + d - 0.04, text: c }); t += d; }
    }
    parts.push({ v, a, end: tl.end, id: scene.id });
    offset += tl.end;
    console.log(`${scene.id}: ${tl.end.toFixed(1)}s (total ${offset.toFixed(1)}s)`);
  }
  // Subtitles: ASS for burning in, SRT for a separate captions file
  const ass = ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, '', '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Inter,38,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,60,60,30,1', '', '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...cues.map((c) => `Dialogue: 0,${stamp(c.from)},${stamp(c.to)},Default,,0,0,0,,${c.text.replace(/\n/g, ' ')}`)].join('\n');
  const assFile = path.join(work, 'subs.ass'); fs.writeFileSync(assFile, ass);
  const srt = cues.map((c, k) => `${k + 1}\n${srtStamp(c.from)} --> ${srtStamp(c.to)}\n${c.text}\n`).join('\n');
  fs.writeFileSync(OUT.replace(/\.mp4$/, '.srt'), srt);
  // Join scenes, then burn subtitles and encode once
  fs.writeFileSync(path.join(work, 'v.txt'), parts.map((p) => `file '${p.v}'`).join('\n'));
  fs.writeFileSync(path.join(work, 'a.txt'), parts.map((p) => `file '${p.a}'`).join('\n'));
  ff(['-f', 'concat', '-safe', '0', '-i', path.join(work, 'v.txt'), '-c', 'copy', path.join(work, 'joined.mp4')]);
  ff(['-f', 'concat', '-safe', '0', '-i', path.join(work, 'a.txt'), '-c', 'copy', path.join(work, 'joined.wav')]);
  ff(['-i', path.join(work, 'joined.mp4'), '-i', path.join(work, 'joined.wav'),
    '-vf', `ass=${assFile}:fontsdir=/usr/share/fonts/opentype/inter`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-shortest', OUT]);
  console.log('wrote', OUT, `${offset.toFixed(1)}s`);
})().catch((e) => { console.error(e); process.exit(1); });
