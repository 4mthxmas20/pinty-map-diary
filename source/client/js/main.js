import { api } from './api.js';
import { state, setUser } from './state.js';
import { toastError } from './components/toast.js';
import * as home from './views/home.js';
import * as mapEditor from './views/mapEditor.js';
import * as placeTimeline from './views/placeTimeline.js';
import * as friends from './views/friends.js';
import * as myMaps from './views/myMaps.js';
import * as mapSettings from './views/mapSettings.js';
import * as settings from './views/settings.js';
import * as dining from './views/dining.js';
import * as diaryEditor from './views/diaryEditor.js';
import * as board from './views/board.js';
import { startDiningBanner, stopDiningBanner } from './components/diningBanner.js';
import { login, register, googleRegister } from './views/auth.js';

// Hash routes → view modules. Each view exports render(params) and destroy().
const routes = [
  { pattern: /^\/$/, view: home, nav: 'home' },
  { pattern: /^\/maps\/(\d+)$/, view: mapEditor, keys: ['mapId'], nav: 'home' },
  { pattern: /^\/maps\/(\d+)\/settings$/, view: mapSettings, keys: ['mapId'], nav: 'my-maps' },
  { pattern: /^\/places\/(\d+)$/, view: placeTimeline, keys: ['placeId'], nav: 'home' },
  { pattern: /^\/friends$/, view: friends, nav: 'friends' },
  { pattern: /^\/my-maps$/, view: myMaps, nav: 'my-maps' },
  { pattern: /^\/settings$/, view: settings, nav: 'settings' },
  { pattern: /^\/sessions\/(\d+)$/, view: dining, keys: ['sessionId'], nav: 'home' },
  // Drawing pages hide the tab bar to give the canvas the whole screen
  { pattern: /^\/places\/(\d+)\/diary$/, view: diaryEditor, keys: ['placeId'], nav: 'home', focus: true },
  { pattern: /^\/diaries\/(\d+)\/edit$/, view: diaryEditor, keys: ['diaryId'], nav: 'home', focus: true },
  { pattern: /^\/boards\/(\d+)$/, view: board, keys: ['boardId'], nav: 'home', focus: true },
  { pattern: /^\/login$/, view: login, public: true },
  { pattern: /^\/register$/, view: register, public: true },
  { pattern: /^\/register\/google$/, view: googleRegister, public: true },
];

const app = document.getElementById('app');
let current = null;

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, queryString = ''] = raw.split('?');
  return { path, query: new URLSearchParams(queryString) };
}

async function router() {
  const { path, query } = parseHash();
  let match = null;
  let route = routes.find((r) => (match = r.pattern.exec(path)));
  if (!route) {
    location.replace('#/');
    return;
  }
  if (!route.public && !state.user) {
    location.replace(`#/login?next=${encodeURIComponent(`#${path}`)}`);
    return;
  }
  if (route.public && state.user) {
    location.replace(query.get('next') || '#/');
    return;
  }

  if (current?.destroy) current.destroy();
  current = route.view;
  const params = { query };
  (route.keys || []).forEach((key, i) => { params[key] = Number(match[i + 1]); });

  updateNav(route.nav);
  document.body.classList.toggle('focus-mode', Boolean(route.focus));
  app.replaceChildren();
  window.scrollTo(0, 0);
  try {
    await route.view.render(app, params);
  } catch (err) {
    toastError(err);
  }
}

// Bottom tab bar and the avatar in the header
const nav = document.getElementById('tab-bar');
const avatarLink = document.getElementById('avatar-link');

function updateNav(active) {
  nav.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

let bannerUserId = null;
document.addEventListener('pinty:user', ({ detail: user }) => {
  nav.hidden = !user;
  avatarLink.hidden = !user;
  document.getElementById('avatar').textContent = user ? [...user.displayName.trim()][0]?.toUpperCase() ?? '' : '';
  document.getElementById('avatar-name').textContent = user ? `@${user.username}` : '';
  // Preference changes also fire this event; only (re)start the banner for a new login
  if ((user?.id ?? null) === bannerUserId) return;
  bannerUserId = user?.id ?? null;
  if (user) startDiningBanner();
  else stopDiningBanner();
});


async function start() {
  try {
    const { data } = await api('/auth/session');
    setUser(data.user);
  } catch {
    setUser(null);
  }
  window.addEventListener('hashchange', router);
  router();
}

start();
