import { h } from '../dom.js';

// A native <dialog>: focus moves inside on open, Esc closes, and focus
// returns to whatever opened it (or to `returnFocus`) on close.
export function openModal({ title, content, wide = false, returnFocus, onClose }) {
  const opener = returnFocus || document.activeElement;
  const titleId = `modal-title-${Math.random().toString(36).slice(2)}`;
  const closeButton = h('button', { class: 'button button-ghost button-small', type: 'button', 'aria-label': 'Close' }, '✕');
  const dialog = h('dialog', { class: `modal${wide ? ' wide' : ''}`, 'aria-labelledby': titleId },
    h('div', { class: 'modal-header' }, h('h2', { id: titleId }, title), closeButton),
    h('div', { class: 'modal-body' }, content));

  const close = (result) => {
    if (dialog.open) dialog.close();
    dialog.dataset.result = result ?? '';
  };
  closeButton.addEventListener('click', () => close());
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose?.(dialog.dataset.result || undefined);
    const target = typeof returnFocus === 'function' ? returnFocus() : opener;
    if (target && document.contains(target)) target.focus();
  });

  document.body.append(dialog);
  dialog.showModal();
  const first = dialog.querySelector('.modal-body input, .modal-body select, .modal-body textarea, .modal-body button');
  (first || closeButton).focus();
  return { dialog, close };
}

export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const cancel = h('button', { class: 'button', type: 'button' }, 'Cancel');
    const ok = h('button', { class: `button ${danger ? 'button-danger' : 'button-primary'}`, type: 'button' }, confirmLabel);
    const { close } = openModal({
      title,
      content: [h('p', {}, message), h('div', { class: 'form-actions' }, cancel, ok)],
      onClose: () => resolve(answer),
    });
    cancel.addEventListener('click', () => close());
    ok.addEventListener('click', () => { answer = true; close(); });
    cancel.focus();
  });
}
