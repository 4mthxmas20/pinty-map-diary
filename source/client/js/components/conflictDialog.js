import { h, formatDate } from '../dom.js';
import { openModal } from './modal.js';

const panel = (heading, entry) => h('section', {},
  h('h3', {}, heading),
  h('p', { class: 'muted' }, `${entry.title} · ${formatDate(entry.visitDate)}`),
  h('pre', {}, entry.body));

// Shown on 412: their latest version next to my draft. The draft is never lost.
// Resolves to 'merge' (keep editing on top of the latest version) or 'discard'.
export function conflictDialog({ theirs, mine, returnFocus }) {
  return new Promise((resolve) => {
    let choice = 'merge';
    const merge = h('button', { class: 'button button-primary', type: 'button' }, 'Edit my draft on top of the latest');
    const discard = h('button', { class: 'button', type: 'button' }, 'Discard my changes');
    const { close } = openModal({
      title: 'Someone saved this entry first',
      wide: true,
      returnFocus,
      content: [
        h('p', {}, `The entry is now at version ${theirs.version}. Compare the two, then copy anything you need into your draft and save again.`),
        h('div', { class: 'compare' }, panel('Their latest version', theirs), panel('Your draft', mine)),
        h('div', { class: 'form-actions spaced' }, discard, merge),
      ],
      onClose: () => resolve(choice),
    });
    merge.addEventListener('click', () => { choice = 'merge'; close(); });
    discard.addEventListener('click', () => { choice = 'discard'; close(); });
  });
}
