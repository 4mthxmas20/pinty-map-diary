import { api } from '../api.js';
import { h } from '../dom.js';
import { state } from '../state.js';
import { showLoading, showEmpty, showError, showContent } from '../states.js';
import { confirmDialog } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { newMapDialog } from './mapForm.js';
import { paintSwatches } from './home.js';

const FILTERS = [['all', 'All'], ['private', 'Private'], ['shared', 'Shared']];

export async function render(app) {
  let maps = [];
  let filter = 'all';
  const list = h('div', {});
  const filterButtons = FILTERS.map(([value, label]) => h('button', {
    class: 'button button-small', type: 'button', 'aria-pressed': String(value === filter),
    onclick: () => {
      filter = value;
      filterButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(FILTERS[i][0] === filter)));
      draw();
    },
  }, label));

  app.append(h('div', { class: 'page' },
    h('div', { class: 'page-header' },
      h('h1', {}, 'My maps'),
      h('button', { class: 'button button-primary', type: 'button', onclick: newMapDialog }, 'New map')),
    h('div', { class: 'row', role: 'group', 'aria-label': 'Filter by visibility' }, filterButtons),
    h('div', { class: 'spaced' }, list)));

  async function remove(map, button) {
    const isOwner = map.myRole === 'owner';
    const ok = await confirmDialog({
      title: isOwner ? 'Delete map?' : 'Leave map?',
      message: isOwner
        ? `“${map.title}” and all its places and entries will be deleted for everyone.`
        : `You will lose access to “${map.title}” until the owner invites you again.`,
      confirmLabel: isOwner ? 'Delete map' : 'Leave map',
      danger: true,
    });
    if (!ok) return;
    button.disabled = true;
    try {
      if (isOwner) await api(`/maps/${map.id}`, { method: 'DELETE' });
      else await api(`/maps/${map.id}/members/${state.user.id}`, { method: 'DELETE' });
      maps = maps.filter((m) => m.id !== map.id);
      toast(isOwner ? 'Map deleted' : 'You left the map');
      draw();
    } catch (err) {
      button.disabled = false;
      toastError(err);
    }
  }

  function draw() {
    const shown = maps.filter((m) => filter === 'all' || m.visibility === filter);
    if (!shown.length) {
      showEmpty(list, filter === 'all' ? 'No maps yet.' : `No ${filter} maps.`,
        h('button', { class: 'button', type: 'button', onclick: newMapDialog }, 'New map'));
      return;
    }
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const ul = h('ul', { class: 'card-grid' }, shown.map((map) => {
      const removeButton = h('button', { class: 'button button-small button-danger', type: 'button' },
        map.myRole === 'owner' ? 'Delete' : 'Leave');
      removeButton.addEventListener('click', () => remove(map, removeButton));
      return h('li', {}, h('div', { class: 'card map-row' },
        h('a', { class: 'map-row-title', href: `#/maps/${map.id}` },
          h('span', { class: 'card-swatch', 'aria-hidden': 'true', dataset: { color: map.color } }), map.title),
        h('p', { class: 'muted' }, `${map.visibility === 'shared' ? 'Shared' : 'Private'} · ${map.myRole} · ${plural(map.placeCount, 'place')} · ${plural(map.memberCount, 'member')}`),
        h('div', { class: 'row' },
          h('a', { class: 'button button-small', href: `#/maps/${map.id}/settings` }, map.myRole === 'owner' ? 'Settings' : 'Members'),
          removeButton)));
    }));
    showContent(list, ul);
    paintSwatches(ul);
  }

  const load = async () => {
    showLoading(list);
    try {
      maps = (await api('/maps')).data.maps;
      draw();
    } catch (err) {
      showError(list, err, load);
    }
  };
  await load();
}

export function destroy() {}
