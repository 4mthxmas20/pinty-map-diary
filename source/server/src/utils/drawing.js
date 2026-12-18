// Hand drawings are stored as vector strokes, not images:
//   { c: '#rrggbb', w: 1-400, e: true|false (eraser), p: [[x, y], …] }
// x and y are 0-10000 across the drawing's width and height, and w is in
// 1/10000ths of the width, so a drawing looks the same at any size.
const MAX_POINTS_PER_STROKE = 2000;
const MAX_STROKES = 1500;
const MAX_POINTS = 60000;

const isCoord = (n) => Number.isInteger(n) && n >= 0 && n <= 10000;

function isStroke(s) {
  return s !== null && typeof s === 'object' && !Array.isArray(s)
    && Object.keys(s).every((k) => ['c', 'w', 'e', 'p'].includes(k))
    && typeof s.c === 'string' && /^#[0-9a-f]{6}$/i.test(s.c)
    && Number.isInteger(s.w) && s.w >= 1 && s.w <= 400
    && (s.e === undefined || typeof s.e === 'boolean')
    && Array.isArray(s.p) && s.p.length >= 1 && s.p.length <= MAX_POINTS_PER_STROKE
    && s.p.every((pt) => Array.isArray(pt) && pt.length === 2 && isCoord(pt[0]) && isCoord(pt[1]));
}

function isDrawing(d) {
  if (!Array.isArray(d) || d.length > MAX_STROKES || !d.every(isStroke)) return false;
  return d.reduce((n, s) => n + s.p.length, 0) <= MAX_POINTS;
}

// Only the known keys, in a fixed shape
const cleanStroke = (s) => ({ c: s.c.toLowerCase(), w: s.w, e: Boolean(s.e), p: s.p });

module.exports = { isStroke, isDrawing, cleanStroke, MAX_STROKES };
