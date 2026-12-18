// A drawing surface for diaries and shared boards. Strokes are vectors
// ({ c, w, e?, p: [[x, y], …] } with x, y in 0-10000 of the width and height),
// so a drawing looks the same on any screen and stays small to store.
const SCALE = 10000;

export const PALETTE = ['#1c1b22', '#962fbf', '#d62976', '#fa7e1e', '#feda75', '#4f5bd5', '#2bb673', '#ffffff'];
export const SIZES = [{ label: 'Fine', w: 18 }, { label: 'Medium', w: 45 }, { label: 'Bold', w: 110 }];

function drawStroke(ctx, s, W, H) {
  const pts = s.p.map(([x, y]) => [(x / SCALE) * W, (y / SCALE) * H]);
  ctx.globalCompositeOperation = s.e ? 'destination-out' : 'source-over';
  ctx.strokeStyle = s.c;
  ctx.fillStyle = s.c;
  ctx.lineWidth = Math.max(1, (s.w / SCALE) * W);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // Smooth through the midpoints so fast strokes do not look jagged
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i += 1) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
  ctx.stroke();
}

// options: strokes, editable, label (accessible name), onStroke(stroke),
// onInk({ key, c, w, e, p, done }) for live streaming while drawing
export function createSketch({ strokes = [], editable = false, label = 'Drawing', onStroke, onInk } = {}) {
  let saved = [...strokes];
  const live = new Map();          // key → stroke being drawn (yours or someone else's)
  let tool = { c: PALETTE[1], w: SIZES[1].w, e: false };
  let W = 0;
  let H = 0;

  const canvas = document.createElement('canvas');
  canvas.className = 'sketch-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  const el = document.createElement('div');
  el.className = `sketch${editable ? ' sketch-editable' : ''}`;
  el.append(canvas);
  const ctx = canvas.getContext('2d');

  function redraw() {
    if (!W || !H) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    saved.forEach((s) => drawStroke(ctx, s, W, H));
    live.forEach((s) => drawStroke(ctx, s, W, H));
  }

  // Keep the backing store sharp on high-density screens
  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    W = rect.width;
    H = rect.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  if (editable) {
    let current = null;
    let pending = [];
    let timer = null;
    const toPoint = (e) => {
      const rect = canvas.getBoundingClientRect();
      const clamp = (v) => Math.min(SCALE, Math.max(0, Math.round(v * SCALE)));
      return [clamp((e.clientX - rect.left) / rect.width), clamp((e.clientY - rect.top) / rect.height)];
    };
    // Stream new points about 16 times a second while drawing
    const flush = (done = false) => {
      if (!current || !onInk) return;
      if (pending.length || done) onInk({ key: current.key, c: current.c, w: current.w, e: current.e, p: pending, done });
      pending = [];
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const key = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
      current = { key, c: tool.c, w: tool.w, e: tool.e, p: [toPoint(e)] };
      pending = [...current.p];
      live.set(key, current);
      redraw();
      timer = setInterval(() => flush(false), 60);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!current) return;
      const pt = toPoint(e);
      const prev = current.p[current.p.length - 1];
      if (Math.abs(pt[0] - prev[0]) + Math.abs(pt[1] - prev[1]) < 12) return;   // skip jitter
      if (current.p.length >= 2000) return;
      current.p.push(pt);
      pending.push(pt);
      redraw();
    });
    const end = () => {
      if (!current) return;
      clearInterval(timer);
      flush(true);
      const { key, ...stroke } = current;
      live.delete(key);
      current = null;
      saved.push(stroke);
      redraw();
      onStroke?.(stroke, key);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  return {
    el,
    setTool(next) { tool = { ...tool, ...next }; },
    getStrokes: () => saved.map((s) => ({ ...s })),
    setStrokes(list) { saved = [...list]; redraw(); },
    undo() { saved.pop(); redraw(); },
    clear() { saved = []; live.clear(); redraw(); },
    // Someone else's stroke as it is being drawn
    ink({ key, c, w, e, p, done }) {
      const s = live.get(key) || { c, w, e, p: [] };
      s.p.push(...p);
      if (done) live.delete(key);
      else live.set(key, s);
      if (done && s.p.length) saved.push(s);   // shown until the saved copy arrives
      redraw();
    },
    destroy() { observer.disconnect(); },
  };
}
