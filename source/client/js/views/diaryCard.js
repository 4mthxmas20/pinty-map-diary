import { h, formatDate } from '../dom.js';
import { createSketch } from '../components/sketch.js';

export const VISIBILITY = [
  ['private', 'Only me', 'Only you (and whoever drew it with you)'],
  ['friends', 'Friends', 'You and your friends on this map'],
  ['map', 'Everyone here', 'Everyone who can see this map'],
];
export const visibilityLabel = (v) => VISIBILITY.find(([key]) => key === v)?.[1] ?? v;

// A diary in the list: who wrote it, when, its text and drawing
export function diaryCard(diary, { onEdit, onDelete, canDelete } = {}) {
  const strokes = diary.board ? diary.board.strokes : diary.drawing;
  const who = diary.board
    ? diary.board.members.map((m) => m.displayName).join(' & ')
    : diary.author.displayName;
  const card = h('article', { class: 'card diary', 'aria-labelledby': `diary-${diary.id}-title` },
    h('div', { class: 'diary-head' },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, [...(diary.author.displayName || '?')][0].toUpperCase()),
      h('div', {},
        h('strong', {}, who),
        h('p', { class: 'muted' }, `${formatDate(diary.createdAt)}${diary.board ? ' · drawn together' : ''}`)),
      h('span', { class: 'badge' }, visibilityLabel(diary.visibility))),
    h('h3', { id: `diary-${diary.id}-title` }, diary.title || (diary.board ? 'Drawn together' : 'Diary')),
    diary.body && h('p', { class: 'entry-body' }, diary.body));
  if (strokes?.length) {
    const sketch = createSketch({ strokes, label: `Drawing in ${diary.title || 'this diary'}` });
    card.append(sketch.el);
  }
  const actions = h('div', { class: 'row' });
  if (diary.isMine && onEdit) actions.append(h('button', { class: 'button button-small', type: 'button', onclick: () => onEdit(diary) }, 'Edit'));
  if ((diary.isMine || canDelete) && onDelete) {
    actions.append(h('button', { class: 'button button-small button-danger', type: 'button', onclick: () => onDelete(diary) }, 'Delete'));
  }
  if (actions.children.length) card.append(actions);
  return card;
}
