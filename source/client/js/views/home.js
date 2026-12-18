import { api } from '../api.js';
import { h } from '../dom.js';
import { state, getMode, setMode } from '../state.js';
import { showLoading, showEmpty, showError, showContent } from '../states.js';
import { newMapDialog } from './mapForm.js';

const ROLE_LABEL = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };

export function mapCard(map) {
  return h('li', {},
    h('a', { class: 'card', href: `#/maps/${map.id}` },
      h('h2', {}, h('span', { class: 'card-swatch', 'aria-hidden': 'true', dataset: { color: map.color } }), map.title),
      map.description && h('p', { class: 'muted' }, map.description),
      h('div', { class: 'row' },
        h('span', { class: 'badge' }, ROLE_LABEL[map.myRole]),
        h('span', { class: 'badge' }, map.visibility === 'shared' ? 'Shared' : 'Private'),
        h('span', { class: 'muted' }, `${map.placeCount} ${map.placeCount === 1 ? 'place' : 'places'}`)),
      map.myRole !== 'owner' && h('p', { class: 'muted' }, `by ${map.owner.displayName}`)));
}

// Swatch colours come from validated hex values; set through the CSSOM (allowed by the CSP)
export function paintSwatches(root) {
  root.querySelectorAll('.card-swatch[data-color]').forEach((el) => { el.style.background = el.dataset.color; });
}

// The two sides of Pinty. Choosing one sets the mode maps open in.
const MODES = [
  { mode: 'eat', emoji: '🍜', title: 'Eat', zh: '吃的', text: 'Friends-only ratings, the public average, and dining sessions where everyone scores the dishes.' },
  { mode: 'play', emoji: '🎨', title: 'Play', zh: '玩的', text: 'Diaries with words and drawings, or one board you draw on together, live.' },
];

export async function render(app) {
  const list = h('div', {});
  const tiles = MODES.map((m) => h('button', {
    type: 'button', class: 'mode-tile', dataset: { mode: m.mode }, 'aria-pressed': String(getMode() === m.mode),
    onclick: () => {
      setMode(m.mode);
      tiles.forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.mode === m.mode)));
      list.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
  },
  h('span', { class: 'mode-emoji', 'aria-hidden': 'true' }, m.emoji),
  h('span', { class: 'mode-title' }, m.title, h('span', { class: 'mode-zh' }, m.zh)),
  h('span', { class: 'mode-text' }, m.text)));
  app.append(h('div', { class: 'page' },
    h('div', { class: 'page-header' },
      h('h1', {}, `Hi, ${state.user.displayName}`),
      h('button', { class: 'button button-primary', type: 'button', onclick: newMapDialog }, 'New map')),
    h('div', { class: 'mode-tiles', role: 'group', 'aria-label': 'What are you up to?' }, tiles),
    h('h2', { class: 'spaced' }, 'Your maps'),
    list));

  const load = async () => {
    showLoading(list);
    try {
      const { data } = await api('/maps');
      if (!data.maps.length) {
        showEmpty(list, 'You have no maps yet — create one, or ask a friend to invite you to theirs.',
          h('button', { class: 'button button-primary', type: 'button', onclick: newMapDialog }, 'Create your first map'));
        return;
      }
      const ul = h('ul', { class: 'card-grid' }, data.maps.map(mapCard));
      showContent(list, ul);
      paintSwatches(ul);
    } catch (err) {
      showError(list, err, load);
    }
  };
  await load();
}

export function destroy() {}
