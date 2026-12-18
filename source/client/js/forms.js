import { h } from './dom.js';

// A labelled input with an error slot wired up through aria-describedby
export function field({ form, name, label, type = 'text', value = '', hint, attrs = {} }) {
  const id = `${form}-${name}`;
  const errorId = `${id}-error`;
  const hintId = hint ? `${id}-hint` : null;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ');
  let control;
  if (type === 'textarea') {
    control = h('textarea', { id, name, 'aria-describedby': describedBy, ...attrs });
    control.value = value;
  } else if (type === 'select') {
    const { options = [], ...rest } = attrs;
    control = h('select', { id, name, 'aria-describedby': describedBy, ...rest },
      options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
  } else {
    control = h('input', { id, name, type, 'aria-describedby': describedBy, ...attrs });
    control.value = value;
  }
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    hint && h('span', { class: 'field-hint', id: hintId }, hint),
    control,
    h('span', { class: 'field-error', id: errorId }));
}

export function formError() {
  return h('p', { class: 'form-error', role: 'alert' });
}

export function clearErrors(form) {
  form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  form.querySelectorAll('.field-error, .form-error').forEach((el) => { el.textContent = ''; });
}

// Puts each server-side validation message under its input
export function showErrors(form, err) {
  clearErrors(form);
  let placed = false;
  for (const { field: name, message } of err.details || []) {
    const input = form.elements[name];
    const slot = input && form.querySelector(`#${CSS.escape(input.id || '')}-error`);
    if (input && slot) {
      input.setAttribute('aria-invalid', 'true');
      slot.textContent = message;
      if (!placed) input.focus();
      placed = true;
    }
  }
  const general = form.querySelector('.form-error');
  if (general && !placed) general.textContent = err.message || 'Something went wrong';
}

// Browser validation first, then submit with the button disabled to prevent double submission
export function onSubmit(form, handler) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors(form);
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const buttons = form.querySelectorAll('button[type="submit"]');
    buttons.forEach((b) => { b.disabled = true; });
    try {
      await handler(new FormData(form));
    } catch (err) {
      showErrors(form, err);
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  });
}
