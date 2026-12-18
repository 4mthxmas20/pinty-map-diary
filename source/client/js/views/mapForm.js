import { api } from '../api.js';
import { h } from '../dom.js';
import { field, formError, onSubmit } from '../forms.js';
import { openModal } from '../components/modal.js';
import { toast } from '../components/toast.js';

export const ICONS = [['pin', 'Pin'], ['star', 'Star'], ['heart', 'Heart'], ['flag', 'Flag']];

// Shared fields for creating a map and for the settings page
export function mapFields(prefix, map = {}) {
  const visibility = map.visibility || 'private';
  const radio = (value, label, hint) => {
    const id = `${prefix}-visibility-${value}`;
    // The same choice cards as everywhere else
    return h('label', { class: 'choice', for: id },
      h('input', { type: 'radio', name: 'visibility', id, value, checked: visibility === value }),
      h('span', {}, h('strong', {}, label), h('span', { class: 'muted' }, hint)));
  };
  return [
    field({ form: prefix, name: 'title', label: 'Title', value: map.title || '', attrs: { required: true, maxlength: 80 } }),
    field({ form: prefix, name: 'description', label: 'Description', type: 'textarea', value: map.description || '', attrs: { maxlength: 500, rows: 3 } }),
    h('fieldset', { class: 'field choices' },
      h('legend', {}, 'Who can see it'),
      radio('private', 'Private', 'only you'),
      radio('shared', 'Shared', 'you and the friends you invite'),
      h('span', { class: 'field-error', id: `${prefix}-visibility-error` })),
    h('div', { class: 'row' },
      field({ form: prefix, name: 'color', label: 'Colour', type: 'color', value: (map.color || '#D62976').trim() }),
      field({ form: prefix, name: 'icon', label: 'Icon', type: 'select', value: map.icon || 'pin', attrs: { options: ICONS } })),
  ];
}

export function readMapForm(data) {
  return {
    title: data.get('title').trim(),
    description: data.get('description').trim(),
    visibility: data.get('visibility'),
    color: data.get('color').toUpperCase(),
    icon: data.get('icon'),
  };
}

export function newMapDialog() {
  const form = h('form', { class: 'form' },
    mapFields('new-map'),
    formError(),
    h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Create map')));
  const { close } = openModal({ title: 'New map', content: form });
  onSubmit(form, async (data) => {
    const { data: res } = await api('/maps', { method: 'POST', body: readMapForm(data) });
    close();
    toast(`Created “${res.map.title}”`);
    location.hash = `#/maps/${res.map.id}`;
  });
}
