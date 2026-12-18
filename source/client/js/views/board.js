import { api } from '../api.js';
import { h } from '../dom.js';
import { state } from '../state.js';
import { showLoading, showError } from '../states.js';
import { confirmDialog, openModal } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { field, formError, onSubmit } from '../forms.js';
import { createSketch } from '../components/sketch.js';
import { watch } from '../realtime.js';
import { drawingTools } from './diaryEditor.js';
import { pickFriendsDialog } from './dining.js';
import { VISIBILITY } from './diaryCard.js';

let stopWatching = null;
let sketch = null;

// A shared drawing board: everyone on it draws on the same canvas. With Ably,
// pen points stream between browsers while drawing; every finished stroke is
// saved, and that saved list is what everyone converges on.
export async function render(app, { boardId }) {
  let board = null;
  const mine = [];   // ids of my saved strokes, newest last, for Undo
  const root = h('div', { class: 'page board-page' });
  app.append(root);
  showLoading(root);

  const live = h('span', { class: 'live-badge' }, 'Updating every few seconds');
  const header = h('div', {});
  const actions = h('div', { class: 'row' });
  const me = () => state.user.id;

  async function refresh() {
    try {
      board = (await api(`/boards/${boardId}`)).data.board;
    } catch (err) {
      if (err.status === 404 && board) {
        destroy();
        toast('You are no longer on this board');
        location.hash = `#/places/${board.place.id}?mode=play`;
        return;
      }
      throw err;
    }
    sketch?.setStrokes(board.strokes.map((s) => s.stroke));
    mine.splice(0, mine.length, ...board.strokes.filter((s) => s.userId === me()).map((s) => s.id));
    drawHeader();
    if (board.status === 'closed') {
      destroy();
      toast('The board was saved as a diary');
      location.hash = `#/places/${board.place.id}?mode=play`;
    }
  }

  function drawHeader() {
    header.replaceChildren(
      h('p', {}, h('a', { href: `#/places/${board.place.id}?mode=play` }, `← ${board.place.name}`)),
      h('div', { class: 'page-header' }, h('h1', {}, '🎨 Drawing together'), live),
      h('ul', { class: 'authors', 'aria-label': 'On this board' }, board.members.map((m) => h('li', {},
        h('strong', {}, m.displayName), m.id === board.hostId && h('span', { class: 'muted' }, 'host')))));
    actions.replaceChildren(...(board.hostId === me()
      ? [h('button', { class: 'button', type: 'button', onclick: invite }, 'Invite friends'),
        h('button', { class: 'button button-primary', type: 'button', onclick: save }, 'Save as diary')]
      : [h('button', { class: 'button button-danger', type: 'button', onclick: leave }, 'Leave board')]));
  }

  async function invite(event) {
    const ids = await pickFriendsDialog({
      placeId: board.place.id, exclude: board.members.map((m) => m.id), title: 'Invite friends', confirmLabel: 'Invite', returnFocus: event.currentTarget,
    });
    for (const userId of ids || []) {
      try { await api(`/boards/${boardId}/members`, { method: 'POST', body: { userId } }); } catch (err) { toastError(err); }
    }
    await refresh();
  }

  async function leave() {
    if (!(await confirmDialog({ title: 'Leave this board?', message: 'What you drew stays on it.', confirmLabel: 'Leave', danger: true }))) return;
    try {
      await api(`/boards/${boardId}/members/${me()}`, { method: 'DELETE', body: {} });
      location.hash = `#/places/${board.place.id}?mode=play`;
    } catch (err) { toastError(err); }
  }

  function save(event) {
    const form = h('form', { class: 'form' },
      field({ form: 'board', name: 'title', label: 'Title (optional)', attrs: { maxlength: 100 } }),
      field({ form: 'board', name: 'body', label: 'A few words (optional)', type: 'textarea', attrs: { maxlength: 10000 } }),
      h('fieldset', { class: 'choices' }, h('legend', {}, 'Who can see it'),
        VISIBILITY.map(([value, label, hint]) => h('label', { class: 'choice' },
          h('input', { type: 'radio', name: 'visibility', value, checked: value === 'friends' }),
          h('span', {}, h('strong', {}, label), h('span', { class: 'muted' }, value === 'private' ? 'Only the people on this board' : hint))))),
      formError(),
      h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Save diary')));
    const { close } = openModal({ title: 'Save the board as a diary', content: form, returnFocus: event.currentTarget });
    onSubmit(form, async (data) => {
      await api(`/boards/${boardId}/close`, {
        method: 'POST',
        body: { title: String(data.get('title')).trim(), body: String(data.get('body')).trim(), visibility: data.get('visibility') },
      });
      close();
      destroy();
      toast('Saved as a diary');
      location.hash = `#/places/${board.place.id}?mode=play`;
    });
  }

  try {
    board = (await api(`/boards/${boardId}`)).data.board;
  } catch (err) {
    showError(root, err, () => window.dispatchEvent(new HashChangeEvent('hashchange')));
    return;
  }
  if (board.status === 'closed') {
    location.replace(`#/places/${board.place.id}?mode=play`);
    return;
  }

  sketch = createSketch({
    strokes: board.strokes.map((s) => s.stroke),
    editable: true,
    label: 'Shared drawing board',
    // Stream pen points to the others while drawing (when live)
    onInk: (ink) => stopWatching?.publish('ink', { ...ink, u: me() }),
    onStroke: async (stroke) => {
      try {
        const { data } = await api(`/boards/${boardId}/strokes`, { method: 'POST', body: { stroke } });
        mine.push(data.id);
      } catch (err) { toastError(err); refresh(); }
    },
  });
  mine.push(...board.strokes.filter((s) => s.userId === me()).map((s) => s.id));
  const undo = async () => {
    const id = mine.pop();
    if (!id) return;
    sketch.undo();
    try { await api(`/boards/${boardId}/strokes/${id}`, { method: 'DELETE', body: {} }); } catch (err) { toastError(err); }
    refresh();
  };

  drawHeader();
  root.replaceChildren(header, actions, h('div', { class: 'card draw-panel board-canvas spaced' }, sketch.el),
    h('div', { class: 'page-dock tool-dock-wrap' }, drawingTools(sketch, { onUndo: undo })));

  stopWatching = watch({
    boardId,
    pollMs: 1500,
    onChange: refresh,
    // Someone else's pen, as they draw; our own echoes are ignored
    onMessage: (name, data) => {
      if (name !== 'ink') return false;
      if (data.u !== me()) sketch?.ink(data);
      return true;
    },
    onMode: (mode) => { live.textContent = mode === 'live' ? 'Live' : 'Updating every few seconds'; live.dataset.mode = mode; },
  });
}

export function destroy() {
  stopWatching?.();
  stopWatching = null;
  sketch?.destroy();
  sketch = null;
}
