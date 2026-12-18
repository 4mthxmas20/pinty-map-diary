import { api } from '../api.js';
import { h, CATEGORIES } from '../dom.js';
import { field, formError, onSubmit } from '../forms.js';
import { openModal } from '../components/modal.js';

// Create a place at lngLat (optionally prefilled from a basemap POI via
// defaults), or edit an existing feature's name and category
export function placeDialog({ mapId, lngLat, feature, defaults, returnFocus, onSaved, onCancel }) {
  const props = feature?.properties || defaults || {};
  let saved = false;
  const form = h('form', { class: 'form' },
    field({ form: 'place', name: 'name', label: 'Name', value: props.name || '', attrs: { required: true, maxlength: 80 } }),
    field({ form: 'place', name: 'category', label: 'Category', type: 'select', value: props.category || 'food', attrs: { options: CATEGORIES } }),
    lngLat && h('p', { class: 'muted' }, `Location: ${lngLat.lat.toFixed(5)}, ${lngLat.lng.toFixed(5)}`),
    formError(),
    h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, feature ? 'Save' : 'Add place')));

  const { close } = openModal({
    title: feature ? 'Edit place' : 'Add a place',
    content: form,
    returnFocus,
    onClose: () => { if (!saved) onCancel?.(); },
  });

  onSubmit(form, async (data) => {
    const body = { name: data.get('name').trim(), category: data.get('category') };
    const { data: result } = feature
      ? await api(`/places/${feature.id}`, { method: 'PATCH', body })
      : await api(`/maps/${mapId}/places`, {
        method: 'POST',
        body: { ...body, lng: lngLat.lng, lat: lngLat.lat, osmId: defaults?.osmId ?? null },
      });
    saved = true;
    close();
    onSaved(result);
  });
}
