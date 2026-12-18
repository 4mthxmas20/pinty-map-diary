import { api } from '../api.js';
import { h, categoryLabel, friendAvgText, publicAvgText, formatDate, todayIso } from '../dom.js';
import { state, getMode, setMode } from '../state.js';
import { field, formError, onSubmit, showErrors } from '../forms.js';
import { showLoading, showEmpty, showError, showContent } from '../states.js';
import { confirmDialog, openModal } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { ratingInput, readRating } from '../components/ratingInput.js';
import { conflictDialog } from '../components/conflictDialog.js';
import { pickFriendsDialog } from './dining.js';
import { diaryCard } from './diaryCard.js';

const RANK = { viewer: 1, editor: 2, owner: 3 };
const draftKey = (entryId) => `pinty:draft:entry:${entryId}`;

// Drafts are a convenience; storage failures must never block editing
function saveDraft(entryId, draft) {
  try { localStorage.setItem(draftKey(entryId), JSON.stringify(draft)); } catch { /* ignore */ }
}
function loadDraft(entryId) {
  try { return JSON.parse(localStorage.getItem(draftKey(entryId)) || 'null'); } catch { return null; }
}
function dropDraft(entryId) {
  try { localStorage.removeItem(draftKey(entryId)); } catch { /* ignore */ }
}

export async function render(app, { placeId, query }) {
  const root = h('div', { class: 'page' });
  app.append(root);

  let place;
  let map;
  let entries = [];
  // Keyset pagination: the API sends a page and the cursor of the next one
  let nextCursor = null;
  const PAGE = 20;
  const entriesUrl = (limit = PAGE, cursor = null) => `/places/${placeId}/entries?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
  let members = [];
  let friendIds = new Set();

  const header = h('div', {});
  const summary = h('div', { class: 'summary-grid' });
  const composer = h('div', {});
  const list = h('div', {});
  // Play mode: diaries and shared boards at this place
  const playActions = h('div', { class: 'row' });
  const playNotice = h('div', {});
  const diaryList = h('div', {});
  const eatBox = h('div', {});
  const playBox = h('div', {});
  let mode = query?.get('mode') === 'play' || (query?.get('mode') !== 'eat' && getMode() === 'play') ? 'play' : 'eat';

  // Eat | Play, in a glass dock at the bottom of the screen
  const modeButtons = [['eat', '🍜 Eat'], ['play', '🎨 Play']].map(([value, label]) => h('button', {
    type: 'button', role: 'radio', class: 'segment', dataset: { mode: value }, onclick: () => switchMode(value),
  }, label));
  const dock = h('div', { class: 'page-dock', role: 'toolbar', 'aria-label': 'Mode' },
    h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Eat or play' }, modeButtons));
  function switchMode(value) {
    mode = value;
    setMode(value);
    modeButtons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === value)));
    eatBox.hidden = value !== 'eat';
    playBox.hidden = value !== 'play';
    if (value === 'play') loadDiaries();
  }

  async function loadDiaries() {
    showLoading(diaryList, 2);
    try {
      const { data } = await api(`/places/${placeId}/diaries`);
      if (!data.diaries.length) {
        showEmpty(diaryList, canWrite() ? 'No diaries here yet. Write one, or draw something together with a friend.' : 'No diaries here yet.');
      } else {
        showContent(diaryList, h('div', { class: 'stack' }, data.diaries.map((d) => diaryCard(d, {
          canDelete: map.myRole === 'owner',
          onEdit: (diary) => { location.hash = `#/diaries/${diary.id}/edit`; },
          onDelete: async (diary) => {
            if (!(await confirmDialog({ title: 'Delete this diary?', message: diary.board ? 'The shared drawing is deleted for everyone who drew it.' : 'This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
            try {
              await api(`/diaries/${diary.id}`, { method: 'DELETE', body: {} });
              toast('Diary deleted');
              loadDiaries();
            } catch (err) { toastError(err); }
          },
        }))));
      }
    } catch (err) {
      showError(diaryList, err, loadDiaries);
    }
  }

  function drawPlay() {
    playActions.replaceChildren();
    if (canWrite()) {
      const together = h('button', { class: 'button', type: 'button' }, '🎨 Draw together');
      together.addEventListener('click', async () => {
        try {
          const memberIds = await pickFriendsDialog({ placeId, title: 'Draw together', confirmLabel: 'Start drawing', returnFocus: together });
          if (!memberIds) return;
          const { data } = await api(`/places/${placeId}/boards`, { method: 'POST', body: { memberIds } });
          location.hash = `#/boards/${data.board.id}`;
        } catch (err) { toastError(err); }
      });
      playActions.append(h('a', { class: 'button button-primary', href: `#/places/${placeId}/diary` }, '✏️ Write a diary'), together);
    }
    api('/me/boards').then(({ data }) => {
      const here = data.boards.filter((b) => b.placeId === Number(placeId));
      playNotice.replaceChildren(...(here.length
        ? [h('p', { class: 'notice' }, '🎨 A shared board is open here. ', h('a', { href: `#/boards/${here[0].id}` }, 'Join it'))]
        : []));
    }).catch(() => {});
  }

  async function load() {
    showLoading(root);
    try {
      place = (await api(`/places/${placeId}`)).data;
      const mapId = place.properties.mapId;
      const [mapRes, entriesRes, membersRes, friendsRes] = await Promise.all([
        api(`/maps/${mapId}`), api(entriesUrl()), api(`/maps/${mapId}/members`), api('/friends'),
      ]);
      map = mapRes.data.map;
      ({ entries, nextCursor } = entriesRes.data);
      members = membersRes.data.members;
      friendIds = new Set(friendsRes.data.friends.map((f) => f.id));
      eatBox.replaceChildren(summary, composer, h('h2', { class: 'spaced' }, 'Entries'), list);
      playBox.replaceChildren(playActions, playNotice, h('h2', { class: 'spaced' }, 'Diaries here'), diaryList);
      showContent(root, header, eatBox, playBox, dock);
      drawHeader();
      drawComposer();
      drawEntries();
      drawPlay();
      switchMode(mode);
    } catch (err) {
      showError(root, err, load);
    }
  }

  async function reloadPlaceAndEntries() {
    // Reload as many entries as are on screen, so a change does not collapse the list
    const limit = Math.min(100, Math.max(PAGE, entries.length));
    const [placeRes, entriesRes] = await Promise.all([api(`/places/${placeId}`), api(entriesUrl(limit))]);
    place = placeRes.data;
    ({ entries, nextCursor } = entriesRes.data);
    drawHeader();
    drawEntries();
  }

  const canWrite = () => RANK[map.myRole] >= RANK.editor;

  function drawHeader() {
    const p = place.properties;
    header.replaceChildren(
      h('p', {}, h('a', { href: `#/maps/${map.id}` }, `← ${map.title}`)),
      h('div', { class: 'page-header' }, h('h1', {}, p.name), h('span', { class: 'badge' }, categoryLabel(p.category))));
    summary.replaceChildren(h('section', { class: 'card' },
      h('h2', {}, 'Friends’ average'),
      p.friendCount
        ? h('p', {}, h('span', { class: 'score' }, Number(p.friendAvg).toFixed(1)), ' / 5 · ',
          `${p.friendCount} ${p.friendCount === 1 ? 'person' : 'people'} in your circle rated this`)
        : h('p', { class: 'muted' }, friendAvgText(p)),
      h('p', { class: 'muted' }, 'Only your own and your friends’ ratings count. Each person is averaged first, so one prolific reviewer cannot dominate.')),
    h('section', { class: 'card' },
      h('h2', {}, 'Everyone'),
      p.publicAvg !== null && p.publicAvg !== undefined
        ? h('p', {}, h('span', { class: 'score' }, Number(p.publicAvg).toFixed(1)), ' / 5 · ',
          `${p.publicCount} people on Pinty rated this`)
        : h('p', { class: 'muted' }, publicAvgText(p)),
      h('p', { class: 'muted' }, 'Anonymous average of everyone who rated this place on any map, shown once at least 3 people have rated it.')));
  }

  function drawComposer() {
    if (!canWrite()) {
      composer.replaceChildren();
      return;
    }
    const open = h('button', { class: 'button button-primary spaced', type: 'button' }, 'Write an entry');
    open.addEventListener('click', () => {
      const form = h('form', { class: 'form' },
        field({ form: 'new-entry', name: 'title', label: 'Title', attrs: { required: true, maxlength: 100 } }),
        field({ form: 'new-entry', name: 'visitDate', label: 'Visit date', type: 'date', value: todayIso(), attrs: { required: true, max: todayIso() } }),
        field({ form: 'new-entry', name: 'body', label: 'What happened?', type: 'textarea', attrs: { required: true, maxlength: 5000 } }),
        ratingInput({ legend: 'Your rating (optional)' }),
        formError(),
        h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Publish entry')));
      const { close } = openModal({ title: `New entry · ${place.properties.name}`, content: form, wide: true });
      onSubmit(form, async (data) => {
        await api(`/places/${placeId}/entries`, {
          method: 'POST',
          body: {
            title: data.get('title').trim(),
            visitDate: data.get('visitDate'),
            body: data.get('body').trim(),
            rating: readRating(data),
          },
        });
        close();
        toast('Entry published');
        await reloadPlaceAndEntries();
      });
    });
    // Dining together: everyone scores dishes on their own phone, live
    const dine = h('button', { class: 'button spaced', type: 'button' }, '🍽 Start a dining session');
    dine.addEventListener('click', async () => {
      try {
        const memberIds = await pickFriendsDialog({ placeId, title: 'Start a dining session', confirmLabel: 'Start', returnFocus: dine });
        if (!memberIds) return;
        const { data } = await api(`/places/${placeId}/sessions`, { method: 'POST', body: { memberIds } });
        location.hash = `#/sessions/${data.session.id}`;
      } catch (err) { toastError(err); }
    });
    composer.replaceChildren(h('div', { class: 'row' }, open, dine));
    // Back into a session already going on here
    api('/me/sessions').then(({ data }) => {
      const here = data.sessions.filter((s) => s.placeId === Number(placeId));
      if (here.length) {
        composer.append(h('p', { class: 'notice' }, '🍽 A dining session is going on here. ',
          h('a', { href: `#/sessions/${here[0].id}` }, 'Open it')));
      }
    }).catch(() => {});
  }

  // Dish scores from a dining session; non-friends' scores stay hidden
  function dishTable(entry) {
    const people = [];
    entry.dishes.forEach((d) => d.ratings.forEach((r) => {
      if (!people.some((p) => p.userId === r.userId)) people.push(r);
    }));
    return h('div', { class: 'table-wrap' }, h('table', { class: 'score-table' },
      h('caption', { class: 'visually-hidden' }, `Dish scores for ${entry.title}`),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Dish'), people.map((p) => h('th', { scope: 'col' }, p.displayName)))),
      h('tbody', {}, entry.dishes.map((d) => h('tr', {},
        h('th', { scope: 'row' }, d.name),
        people.map((p) => {
          const r = d.ratings.find((x) => x.userId === p.userId);
          if (!r) return h('td', {}, '—');
          return r.ratingVisible
            ? h('td', { title: r.note || undefined }, `${r.rating} ★`)
            : h('td', { class: 'muted' }, 'friends only');
        }))))));
  }

  function drawEntries() {
    if (!entries.length) {
      showEmpty(list, canWrite() ? 'No entries yet — write the first one.' : 'No entries yet.');
      return;
    }
    const more = nextCursor && h('button', { class: 'button spaced', type: 'button' }, 'Show older entries');
    if (more) {
      more.addEventListener('click', async () => {
        more.disabled = true;
        more.textContent = 'Loading…';
        try {
          const { data } = await api(entriesUrl(PAGE, nextCursor));
          entries = [...entries, ...data.entries];
          nextCursor = data.nextCursor;
          drawEntries();
          // move focus to the first new entry, not back to the top of the page
          const first = list.querySelectorAll('article')[entries.length - data.entries.length];
          if (first) {
            first.tabIndex = -1;
            first.focus();
          }
        } catch (err) {
          more.disabled = false;
          more.textContent = 'Show older entries';
          toastError(err);
        }
      });
    }
    showContent(list, h('div', { class: 'stack' }, entries.map(entryCard)), ...(more ? [more] : []));
  }

  function authorChip(entry, author) {
    const rating = author.ratingVisible
      ? (author.rating ? `${author.rating} ★` : 'not rated')
      : 'Rating visible to friends only';
    const chip = h('li', {}, h('strong', {}, author.displayName), h('span', { class: 'muted' }, rating));
    const isMe = author.id === state.user.id;
    const isCreator = entry.createdBy?.id === state.user.id;
    if (entry.authors.length > 1 && (isMe || isCreator)) {
      chip.append(h('button', {
        class: 'button button-ghost button-small', type: 'button',
        'aria-label': isMe ? 'Leave as co-author' : `Remove ${author.displayName} as co-author`,
        onclick: async () => {
          const ok = await confirmDialog({
            title: isMe ? 'Leave this entry?' : `Remove ${author.displayName}?`,
            message: isMe ? 'You will no longer be able to edit or rate it.' : 'They will no longer be able to edit or rate this entry.',
            confirmLabel: isMe ? 'Leave' : 'Remove',
            danger: true,
          });
          if (!ok) return;
          try {
            await api(`/entries/${entry.id}/authors/${author.id}`, { method: 'DELETE' });
            await reloadPlaceAndEntries();
          } catch (err) { toastError(err); }
        },
      }, '✕'));
    }
    return chip;
  }

  function entryCard(entry) {
    const card = h('article', { class: 'card entry', 'aria-labelledby': `entry-${entry.id}-title` });
    const actions = h('div', { class: 'row' });

    if (entry.isAuthor) {
      const editButton = h('button', { class: 'button button-small', type: 'button' }, 'Edit');
      editButton.addEventListener('click', () => startEditing(entry, card));
      actions.append(editButton);

      const editorIds = new Set(members.filter((m) => m.role !== 'viewer').map((m) => m.id));
      const authorIds = new Set(entry.authors.map((a) => a.id));
      const candidates = members.filter((m) => editorIds.has(m.id) && friendIds.has(m.id) && !authorIds.has(m.id));
      if (candidates.length) {
        const invite = h('button', { class: 'button button-small', type: 'button' }, 'Invite co-author');
        invite.addEventListener('click', () => inviteDialog(entry, candidates, invite));
        actions.append(invite);
      }
    }
    const mayDelete = map.myRole === 'owner' || (canWrite() && entry.createdBy?.id === state.user.id);
    if (mayDelete) {
      actions.append(h('button', {
        class: 'button button-small button-danger', type: 'button',
        onclick: async () => {
          const ok = await confirmDialog({ title: 'Delete entry?', message: `“${entry.title}” will be deleted for all its authors.`, confirmLabel: 'Delete', danger: true });
          if (!ok) return;
          try {
            await api(`/entries/${entry.id}`, { method: 'DELETE' });
            dropDraft(entry.id);
            toast('Entry deleted');
            await reloadPlaceAndEntries();
          } catch (err) { toastError(err); }
        },
      }, 'Delete'));
    }

    card.append(
      h('h3', { id: `entry-${entry.id}-title` }, entry.title),
      h('p', { class: 'entry-meta' }, `Visited ${formatDate(entry.visitDate)} · version ${entry.version}`),
      h('p', { class: 'entry-body' }, entry.body),
      entry.dishes?.length > 0 ? dishTable(entry) : '',
      h('ul', { class: 'authors', 'aria-label': 'Authors' }, entry.authors.map((a) => authorChip(entry, a))),
      entry.isAuthor ? ratingInput({
        name: `my-rating-${entry.id}`,
        legend: 'Your rating',
        value: entry.myRating,
        onChange: async (rating) => {
          try {
            await api(`/entries/${entry.id}/authors/me/rating`, { method: 'PUT', body: { rating } });
            toast(rating ? `Rated ${rating} ★` : 'Rating cleared');
            const placeRes = await api(`/places/${placeId}`);
            place = placeRes.data;
            drawHeader();
          } catch (err) { toastError(err); }
        },
      }) : '',
      actions);
    return card;
  }

  function inviteDialog(entry, candidates, opener) {
    const form = h('form', { class: 'form' },
      field({
        form: 'invite-author', name: 'userId', label: 'Friend (must be an editor of this map)', type: 'select',
        value: String(candidates[0].id),
        attrs: { options: candidates.map((c) => [String(c.id), `${c.displayName} (@${c.username})`]) },
      }),
      formError(),
      h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Invite')));
    const { close } = openModal({ title: 'Invite a co-author', content: form, returnFocus: opener });
    onSubmit(form, async (data) => {
      await api(`/entries/${entry.id}/authors`, { method: 'POST', body: { userId: Number(data.get('userId')) } });
      close();
      toast('Co-author added');
      await reloadPlaceAndEntries();
    });
  }

  // Editing with an optimistic lock: remember the version we started from,
  // keep a local draft, and resolve 412 conflicts in a dialog.
  function startEditing(entry, card) {
    const stored = loadDraft(entry.id);
    let baseVersion = stored?.baseVersion ?? entry.version;
    const initial = stored || { title: entry.title, visitDate: entry.visitDate, body: entry.body };

    const theirsBox = h('div', {});
    const saveButton = h('button', { class: 'button button-primary', type: 'submit' }, 'Save');
    const cancelButton = h('button', { class: 'button', type: 'button' }, 'Cancel');
    const versionNote = h('p', { class: 'muted' });
    const form = h('form', { class: 'form' },
      theirsBox,
      field({ form: `edit-${entry.id}`, name: 'title', label: 'Title', value: initial.title, attrs: { required: true, maxlength: 100 } }),
      field({ form: `edit-${entry.id}`, name: 'visitDate', label: 'Visit date', type: 'date', value: initial.visitDate, attrs: { required: true, max: todayIso() } }),
      field({ form: `edit-${entry.id}`, name: 'body', label: 'Text', type: 'textarea', value: initial.body, attrs: { required: true, maxlength: 5000 } }),
      versionNote,
      formError(),
      h('div', { class: 'form-actions' }, cancelButton, saveButton));

    const showVersion = () => { versionNote.textContent = `Editing from version ${baseVersion}.`; };
    showVersion();
    if (stored) toast('Restored your unsaved draft');

    const readForm = () => ({
      title: form.elements.title.value,
      visitDate: form.elements.visitDate.value,
      body: form.elements.body.value,
    });
    form.addEventListener('input', () => saveDraft(entry.id, { ...readForm(), baseVersion }));

    const finish = async () => {
      await reloadPlaceAndEntries();
      list.querySelector(`#entry-${entry.id}-title`)?.closest('article')?.querySelector('button')?.focus();
    };

    cancelButton.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Discard your changes?', message: 'Your draft for this entry will be deleted.', confirmLabel: 'Discard', danger: true });
      if (!ok) return;
      dropDraft(entry.id);
      finish();
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const draft = readForm();
      saveButton.disabled = true;
      try {
        await api(`/entries/${entry.id}`, {
          method: 'PATCH',
          headers: { 'If-Match': `"v${baseVersion}"` },
          body: { title: draft.title.trim(), visitDate: draft.visitDate, body: draft.body.trim() },
        });
        dropDraft(entry.id);
        toast('Entry saved');
        await finish();
      } catch (err) {
        saveButton.disabled = false;
        if (err.status === 412 && err.data?.current) {
          const theirs = err.data.current;
          const choice = await conflictDialog({ theirs, mine: draft, returnFocus: saveButton });
          if (choice === 'discard') {
            dropDraft(entry.id);
            await finish();
            return;
          }
          // Keep the draft, rebase it on the latest version and show theirs for reference
          baseVersion = theirs.version;
          saveDraft(entry.id, { ...draft, baseVersion });
          showVersion();
          theirsBox.replaceChildren(h('section', { class: 'card' },
            h('h4', {}, `Latest saved version (v${theirs.version}) — copy what you need into your draft`),
            h('p', { class: 'muted' }, `${theirs.title} · ${formatDate(theirs.visitDate)}`),
            h('p', { class: 'entry-body' }, theirs.body)));
          saveButton.focus();
        } else {
          showErrors(form, err);
        }
      }
    });

    card.replaceChildren(h('h3', {}, `Editing “${entry.title}”`), form);
    form.elements.title.focus();
  }

  await load();
}

export function destroy() {}
