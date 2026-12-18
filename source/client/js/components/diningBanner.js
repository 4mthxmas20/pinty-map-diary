import { api } from '../api.js';
import { h } from '../dom.js';
import { watch } from '../realtime.js';
import { state } from '../state.js';

// A glass pill under the header while the user is at a dining session, so a
// friend who was just invited sees it straight away (live with Ably, else polled)
let stop = null;
const banner = h('div', { class: 'dining-banner', role: 'status', hidden: true });

function draw(sessions) {
  const current = location.hash.match(/^#\/(sessions|boards)\/(\d+)/);
  const others = sessions.filter((s) => !(current && (current[1] === 'boards') === Boolean(s.board) && String(s.id) === current[2]));
  banner.hidden = !others.length;
  document.body.classList.toggle('has-dining-banner', !banner.hidden);
  if (!others.length) return;
  const s = others[0];
  banner.replaceChildren(
    h('span', {}, s.board ? '🎨 ' : '🍽 ', h('strong', {}, s.placeName),
      s.hostId === state.user?.id ? ' · you are hosting' : ` · ${s.board ? 'drawing' : 'dining'} with ${s.hostName ?? 'friends'}`,
      others.length > 1 ? ` (+${others.length - 1} more)` : ''),
    h('a', { class: 'button button-small button-primary', href: s.board ? `#/boards/${s.id}` : `#/sessions/${s.id}` },
      s.status === 'rating' ? 'Give your score' : 'Join'));
}

async function refresh() {
  const [{ data: s }, { data: b }] = await Promise.all([
    api('/me/sessions', { redirectOn401: false }), api('/me/boards', { redirectOn401: false }),
  ]);
  // Shared boards show up like sessions, with their own link
  draw([...s.sessions, ...b.boards.map((x) => ({ ...x, board: true }))]);
}

export function startDiningBanner() {
  if (!banner.isConnected) document.querySelector('.site-header').after(banner);
  stop?.();
  stop = watch({ onChange: refresh, pollMs: 30_000, livePollMs: 120_000 });
  refresh().catch(() => {});
}

export function stopDiningBanner() {
  stop?.();
  stop = null;
  banner.hidden = true;
  document.body.classList.remove('has-dining-banner');
}

window.addEventListener('hashchange', () => { if (stop) refresh().catch(() => {}); });
