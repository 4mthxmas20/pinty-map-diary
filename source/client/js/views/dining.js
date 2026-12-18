import { api } from '../api.js';
import { h } from '../dom.js';
import { state } from '../state.js';
import { showLoading, showError } from '../states.js';
import { confirmDialog, openModal } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { formError, onSubmit } from '../forms.js';
import { watch } from '../realtime.js';

let stopWatching = null;

const avg = (ratings) => (ratings.length ? (ratings.reduce((s, r) => s + r.rating, 0) / ratings.length).toFixed(1) : null);

// Five star buttons; tapping the current score clears it
function stars({ label, value, onPick, disabled = false }) {
  return h('div', { class: 'stars', role: 'radiogroup', 'aria-label': label },
    [1, 2, 3, 4, 5].map((n) => h('button', {
      type: 'button', role: 'radio', class: 'star', disabled,
      'aria-checked': String(value === n), 'aria-label': `${n} of 5`,
      dataset: { on: String(value !== null && n <= value) },
      onclick: () => onPick(value === n ? null : n),
    }, '★')));
}

// Choose friends to bring to the table: a dialog of checkboxes
export async function pickFriendsDialog({ placeId, exclude = [], title, confirmLabel, returnFocus }) {
  const { data } = await api(`/places/${placeId}/dining-friends`);
  const friends = data.friends.filter((f) => !exclude.includes(f.id));
  return new Promise((resolve) => {
    let done = false;
    const form = h('form', { class: 'form' },
      friends.length
        ? h('fieldset', { class: 'choices' },
          h('legend', {}, 'Who is at the table?'),
          friends.map((f) => h('label', { class: 'choice' },
            h('input', { type: 'checkbox', name: 'member', value: String(f.id) }),
            h('span', {}, h('strong', {}, f.displayName), h('span', { class: 'muted' }, `@${f.username}`)))))
        : h('p', { class: 'muted' }, 'None of your friends can join yet: they need to be friends with you and editors of this map.'),
      formError(),
      h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, confirmLabel)));
    const { close } = openModal({ title, content: form, returnFocus, onClose: () => { if (!done) resolve(null); } });
    onSubmit(form, async (fd) => {
      done = true;
      close();
      resolve(fd.getAll('member').map(Number));
    });
  });
}

export async function render(app, { sessionId }) {
  let session = null;
  let mode = 'polling';
  let pending = false;   // a remote update arrived while the user was typing

  const root = h('div', { class: 'page dining' });
  app.append(root);
  const live = h('span', { class: 'live-badge' });
  const top = h('div', {});
  const body = h('div', { class: 'stack' });

  const me = () => state.user.id;
  const isHost = () => session.hostId === me();
  const nameOf = (userId) => session.members.find((m) => m.id === userId)?.displayName ?? 'Someone who left';

  async function call(path, method, payload) {
    try {
      const { data } = await api(`/sessions/${sessionId}${path}`, { method, body: payload ?? {} });
      if (data?.session) { session = data.session; draw(); }
      return data;
    } catch (err) {
      toastError(err);
      return null;
    }
  }

  function drawLive() {
    live.textContent = mode === 'live' ? 'Live' : 'Updating every few seconds';
    live.dataset.mode = mode;
  }

  function memberChips() {
    return h('ul', { class: 'authors', 'aria-label': 'At the table' }, session.members.map((m) => h('li', {},
      h('strong', {}, m.displayName),
      m.id === session.hostId && h('span', { class: 'muted' }, 'host'),
      session.status === 'rating' && h('span', { class: 'muted' }, m.overallRating ? `✓ ${m.overallRating} ★` : 'scoring…'),
      isHost() && m.id !== me() && session.status !== 'closed' && h('button', {
        class: 'button button-ghost button-small', type: 'button', 'aria-label': `Remove ${m.displayName}`,
        onclick: async () => {
          if (await confirmDialog({ title: `Remove ${m.displayName}?`, message: 'Their dish scores stay.', confirmLabel: 'Remove', danger: true })) {
            await call(`/members/${m.id}`, 'DELETE');
            await refresh();
          }
        },
      }, '✕'))));
  }

  // Everyone's score for every dish, side by side
  function scoreTable() {
    if (!session.dishes.length) return h('p', { class: 'muted' }, 'No dishes were added.');
    return h('div', { class: 'table-wrap' }, h('table', { class: 'score-table' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Dish'),
        session.members.map((m) => h('th', { scope: 'col' }, m.displayName)),
        h('th', { scope: 'col' }, 'Average'))),
      h('tbody', {}, session.dishes.map((d) => h('tr', {},
        h('th', { scope: 'row' }, d.name),
        session.members.map((m) => {
          const r = d.ratings.find((x) => x.userId === m.id);
          return h('td', { title: r?.note || undefined }, r ? `${r.rating} ★` : '—');
        }),
        h('td', {}, avg(d.ratings) ? `${avg(d.ratings)} ★` : '—'))))));
  }

  function dishCard(dish) {
    const mine = dish.ratings.find((r) => r.userId === me());
    const others = dish.ratings.filter((r) => r.userId !== me());
    const note = h('input', {
      type: 'text', class: 'note-input', maxlength: 200, value: mine?.note ?? '',
      placeholder: mine ? 'Add a note (optional)' : 'Score it first to add a note',
      disabled: !mine, 'aria-label': `Note for ${dish.name}`,
    });
    note.addEventListener('change', () => call(`/dishes/${dish.id}/rating`, 'PUT', { rating: mine.rating, note: note.value.trim() }));
    const removable = dish.addedBy === me() || isHost();
    return h('article', { class: 'card dish' },
      h('div', { class: 'dish-head' },
        h('h3', {}, dish.name),
        h('span', { class: 'muted' }, avg(dish.ratings) ? `avg ${avg(dish.ratings)} ★ · ${dish.ratings.length}` : 'no scores yet'),
        removable && h('button', {
          class: 'button button-ghost button-small', type: 'button', 'aria-label': `Remove ${dish.name}`,
          onclick: () => call(`/dishes/${dish.id}`, 'DELETE'),
        }, '✕')),
      stars({
        label: `Your score for ${dish.name}`,
        value: mine?.rating ?? null,
        onPick: (rating) => call(`/dishes/${dish.id}/rating`, 'PUT', { rating, note: rating ? (mine?.note ?? '') : '' }),
      }),
      note,
      others.length > 0 && h('ul', { class: 'others' }, others.map((r) => h('li', {},
        h('strong', {}, nameOf(r.userId)), ` ${r.rating} ★`, r.note && h('span', { class: 'muted' }, ` · ${r.note}`)))));
  }

  const dishInput = h('input', { type: 'text', name: 'name', maxlength: 80, required: true, placeholder: 'e.g. Roast goose rice', 'aria-label': 'Dish name', autocomplete: 'off' });
  const addForm = h('form', { class: 'add-dish' }, dishInput,
    h('button', { class: 'button button-primary', type: 'submit' }, 'Add dish'), formError());
  onSubmit(addForm, async (fd) => {
    const name = String(fd.get('name')).trim();
    if (!name) return;
    const { data } = await api(`/sessions/${sessionId}/dishes`, { method: 'POST', body: { name } });
    session = data.session;
    dishInput.value = '';
    draw();
    dishInput.focus();
  });

  function drawOpen() {
    const footer = h('div', { class: 'row' });
    if (isHost()) {
      footer.append(
        h('button', { class: 'button', type: 'button', onclick: invite }, 'Invite friends'),
        h('button', {
          class: 'button button-primary', type: 'button',
          onclick: async () => {
            if (await confirmDialog({ title: 'Finish ordering?', message: 'Nobody can add or score dishes after this. Everyone then gives the place an overall score.', confirmLabel: 'Finish ordering' })) {
              await call('/finish', 'POST');
            }
          },
        }, 'Finish ordering'));
    } else {
      footer.append(h('button', { class: 'button button-danger', type: 'button', onclick: leave }, 'Leave session'));
    }
    const rest = [
      session.dishes.length
        ? h('div', { class: 'stack' }, session.dishes.map(dishCard))
        : h('p', { class: 'state-message' }, 'Add the dishes on your table, then everyone scores them on their own phone.'),
      footer,
    ];
    // Keep the add-dish form attached: moving it would blur the field and drop
    // what someone is typing whenever a friend's update arrives.
    if (body.firstElementChild === addForm) {
      while (addForm.nextSibling) addForm.nextSibling.remove();
      body.append(...rest);
    } else {
      body.replaceChildren(addForm, ...rest);
    }
  }

  function drawRating() {
    const mine = session.members.find((m) => m.id === me());
    const done = session.members.filter((m) => m.overallRating).length;
    const footer = h('div', { class: 'row' });
    if (isHost()) {
      footer.append(h('button', { class: 'button button-primary', type: 'button', onclick: save }, 'Save as entry'));
    } else {
      footer.append(h('p', { class: 'muted' }, `${session.members.find((m) => m.id === session.hostId)?.displayName ?? 'The host'} saves the meal when everyone is done.`));
    }
    body.replaceChildren(
      h('section', { class: 'card' },
        h('h2', {}, `Your overall score for ${session.place.name}`),
        stars({ label: 'Your overall score', value: mine?.overallRating ?? null, onPick: (rating) => call('/overall', 'PUT', { rating }) }),
        h('p', { class: 'muted' }, `${done} of ${session.members.length} have scored. This becomes your rating on the saved entry.`)),
      h('section', { class: 'card' }, h('h2', {}, 'Dish scores'), scoreTable()),
      footer);
  }

  function drawClosed() {
    body.replaceChildren(
      h('section', { class: 'card' },
        h('h2', {}, 'Saved'),
        h('p', {}, 'This meal is now an entry co-written by everyone at the table.'),
        h('a', { class: 'button button-primary', href: `#/places/${session.place.id}` }, 'View the entry')),
      h('section', { class: 'card' }, h('h2', {}, 'Dish scores'), scoreTable()));
  }

  function draw() {
    // Do not yank the text field away from someone typing a note
    if (root.contains(document.activeElement) && document.activeElement.classList.contains('note-input')) {
      pending = true;
      return;
    }
    const phase = { open: 'Ordering', rating: 'Overall scores', closed: 'Saved' }[session.status];
    top.replaceChildren(
      h('p', {}, h('a', { href: `#/places/${session.place.id}` }, `← ${session.place.name}`)),
      h('div', { class: 'page-header' },
        h('h1', {}, `🍽 ${session.place.name}`),
        h('span', { class: 'row' }, h('span', { class: 'badge' }, phase), session.status !== 'closed' && live)),
      memberChips());
    ({ open: drawOpen, rating: drawRating, closed: drawClosed })[session.status]();
  }
  root.addEventListener('focusout', () => { if (pending) { pending = false; setTimeout(draw); } });

  async function invite(event) {
    const ids = await pickFriendsDialog({
      placeId: session.place.id, exclude: session.members.map((m) => m.id),
      title: 'Invite friends', confirmLabel: 'Invite', returnFocus: event.currentTarget,
    });
    for (const userId of ids || []) await call('/members', 'POST', { userId });  
  }

  async function leave() {
    if (!(await confirmDialog({ title: 'Leave this session?', message: 'Your dish scores stay with the table.', confirmLabel: 'Leave', danger: true }))) return;
    try {
      await api(`/sessions/${sessionId}/members/${me()}`, { method: 'DELETE', body: {} });
      toast('You left the session');
      location.hash = `#/places/${session.place.id}`;
    } catch (err) { toastError(err); }
  }

  async function save() {
    const missing = session.members.filter((m) => !m.overallRating).map((m) => m.displayName);
    if (missing.length && !(await confirmDialog({
      title: 'Save without everyone?', message: `${missing.join(', ')} ${missing.length === 1 ? 'has' : 'have'} not scored yet. They will be co-authors without a rating.`, confirmLabel: 'Save anyway',
    }))) return;
    const data = await call('/close', 'POST', {});
    if (data) {
      toast('Saved as an entry');
      location.hash = `#/places/${session.place.id}`;
    }
  }

  async function refresh() {
    try {
      const { data } = await api(`/sessions/${sessionId}`);
      session = data.session;
    } catch (err) {
      // Removed from the table, or the map became private
      if (err.status === 404 && session) {
        destroy();
        toast('You are no longer in this dining session');
        location.hash = `#/places/${session.place.id}`;
        return;
      }
      throw err;
    }
    draw();
    if (session.status === 'closed') destroy();
  }

  showLoading(root);
  try {
    await refresh();
  } catch (err) {
    showError(root, err, () => window.dispatchEvent(new HashChangeEvent('hashchange')));
    return;
  }
  root.replaceChildren(top, body);
  draw();
  drawLive();
  if (session.status !== 'closed') {
    stopWatching = watch({
      sessionId,
      onChange: refresh,
      onMode: (m) => { mode = m; drawLive(); },
    });
  }
}

export function destroy() {
  stopWatching?.();
  stopWatching = null;
}
