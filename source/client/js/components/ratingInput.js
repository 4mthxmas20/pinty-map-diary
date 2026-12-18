import { h } from '../dom.js';

let counter = 0;

// A fieldset of radios: keyboard and screen-reader friendly without extra code
export function ratingInput({ name = 'rating', legend = 'Your rating', value = null, allowNone = true, onChange } = {}) {
  counter += 1;
  const options = [];
  if (allowNone) options.push(['', 'No rating']);
  for (let i = 1; i <= 5; i += 1) options.push([String(i), `${i} ★`]);
  const fieldset = h('fieldset', { class: 'field' },
    h('legend', {}, legend),
    h('div', { class: 'rating-options' }, options.map(([v, text]) => {
      const id = `rating-${counter}-${v || 'none'}`;
      const input = h('input', {
        type: 'radio', name, id, value: v,
        checked: String(value ?? '') === v,
        class: 'visually-hidden',
      });
      if (onChange) input.addEventListener('change', () => onChange(v === '' ? null : Number(v)));
      return h('label', { for: id }, input, h('span', {}, text));
    })));
  return fieldset;
}

export const readRating = (formData, name = 'rating') => {
  const v = formData.get(name);
  return v ? Number(v) : null;
};
