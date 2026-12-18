// Small DOM builder. User content always goes in as text nodes, never as HTML.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el) {
  el.replaceChildren();
  return el;
}

export function formatDate(iso) {
  // Dates arrive as YYYY-MM-DD; build a local date so the day never shifts
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function todayIso() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const CATEGORIES = [
  ['food', 'Food'], ['cafe', 'Cafe'], ['study', 'Study'],
  ['outdoor', 'Outdoor'], ['shopping', 'Shopping'], ['other', 'Other'],
];

export const categoryLabel = (value) => CATEGORIES.find(([v]) => v === value)?.[1] ?? value;

// The anonymous average across every Pinty user (shown from 3 raters)
export function publicAvgText({ publicAvg, publicCount }) {
  if (publicAvg === null || publicAvg === undefined) {
    return publicCount ? `Not enough ratings yet (${publicCount})` : 'No public ratings yet';
  }
  return `${Number(publicAvg).toFixed(1)} · ${publicCount} people`;
}

// The average for the map's current view: 'friends' or 'everyone'
export const scoreOf = (props, scope) => (scope === 'everyone' ? props.publicAvg : props.friendAvg) ?? null;
export const scoreText = (props, scope) => (scope === 'everyone' ? publicAvgText(props) : friendAvgText(props));

export function friendAvgText({ friendAvg, friendCount }) {
  if (!friendCount) return 'No friend ratings yet';
  return `${Number(friendAvg).toFixed(1)} · ${friendCount} ${friendCount === 1 ? 'friend' : 'friends'}`;
}
