import { api } from '../api.js';
import { h } from '../dom.js';
import { showLoading, showError } from '../states.js';
import { toast, toastError } from '../components/toast.js';
import { formError, field, showErrors } from '../forms.js';
import { createSketch, PALETTE, SIZES } from '../components/sketch.js';
import { VISIBILITY } from './diaryCard.js';

let sketch = null;

// Brushes, colours, eraser and undo, in a glass dock at the bottom
export function drawingTools(target, { onUndo } = {}) {
  let color = PALETTE[1];
  let erase = false;
  const swatches = PALETTE.map((c) => h('button', {
    type: 'button', class: 'swatch', 'aria-label': `Colour ${c}`, 'aria-pressed': String(c === color), dataset: { color: c },
    onclick: () => { color = c; erase = false; sync(); },
  }));
  const sizes = SIZES.map((s) => h('button', {
    type: 'button', class: 'size', 'aria-label': `${s.label} brush`, 'aria-pressed': String(s.w === SIZES[1].w), dataset: { w: String(s.w) },
    onclick: () => { sizes.forEach((b) => b.setAttribute('aria-pressed', String(b === sizeButton(s.w)))); target.setTool({ w: s.w }); },
  }, h('span', { class: 'dot', dataset: { size: s.label.toLowerCase() } })));
  const sizeButton = (w) => sizes.find((b) => Number(b.dataset.w) === w);
  const eraser = h('button', { type: 'button', class: 'button button-small', 'aria-pressed': 'false', onclick: () => { erase = !erase; sync(); } }, 'Eraser');
  const undo = h('button', { type: 'button', class: 'button button-small', onclick: () => (onUndo ? onUndo() : target.undo()) }, 'Undo');
  function sync() {
    swatches.forEach((b) => b.setAttribute('aria-pressed', String(!erase && b.dataset.color === color)));
    eraser.setAttribute('aria-pressed', String(erase));
    target.setTool({ c: color, e: erase });
  }
  // Swatch colours come from the fixed palette; set through the CSSOM (allowed by the CSP)
  queueMicrotask(() => swatches.forEach((b) => { b.style.setProperty('--swatch', b.dataset.color); }));
  return h('div', { class: 'tool-dock', role: 'toolbar', 'aria-label': 'Drawing tools' },
    h('div', { class: 'swatches' }, swatches), h('div', { class: 'sizes' }, sizes), eraser, undo);
}

// Write a new diary at a place, or edit one of yours
export async function render(app, { placeId, diaryId }) {
  const root = h('div', { class: 'page diary-editor' });
  app.append(root);
  showLoading(root);
  let diary = null;
  let place;
  try {
    if (diaryId) {
      diary = (await api(`/diaries/${diaryId}`)).data.diary;
      placeId = diary.placeId;    
    }
    place = (await api(`/places/${placeId}`)).data;
  } catch (err) {
    showError(root, err, () => window.dispatchEvent(new HashChangeEvent('hashchange')));
    return;
  }

  sketch = createSketch({ strokes: diary?.drawing || [], editable: true, label: 'Your drawing' });
  const form = h('form', { class: 'form' });
  const writePanel = h('div', { class: 'card stack' },
    field({ form: 'diary', name: 'title', label: 'Title (optional)', value: diary?.title || '', attrs: { maxlength: 100 } }),
    field({ form: 'diary', name: 'body', label: 'What did you do here?', type: 'textarea', value: diary?.body || '', attrs: { maxlength: 10000 } }));
  const drawPanel = h('div', { class: 'card draw-panel board-canvas', hidden: true }, sketch.el);
  // Brushes and colours join the bottom dock while drawing
  const tools = drawingTools(sketch);
  tools.hidden = true;
  const visibility = h('fieldset', { class: 'choices' }, h('legend', {}, 'Who can read it'),
    VISIBILITY.map(([value, label, hint]) => h('label', { class: 'choice' },
      h('input', { type: 'radio', name: 'visibility', value, checked: (diary?.visibility || 'friends') === value }),
      h('span', {}, h('strong', {}, label), h('span', { class: 'muted' }, hint)))));
  const error = formError();
  const save = h('button', { class: 'button button-primary', type: 'submit' }, diary ? 'Save changes' : 'Publish diary');
  form.append(writePanel, drawPanel, visibility, error, h('div', { class: 'form-actions' }, save));

  // Write | Draw: a mode switch at the bottom of the screen
  const tabs = [['write', 'Write'], ['draw', 'Draw']].map(([value, label]) => h('button', {
    type: 'button', role: 'radio', class: 'segment', 'aria-checked': String(value === 'write'),
    onclick: () => {
      tabs.forEach((t) => t.setAttribute('aria-checked', String(t === tabButton(value))));
      writePanel.hidden = value !== 'write';
      drawPanel.hidden = value !== 'draw';
      tools.hidden = value !== 'draw';
    },
  }, label));
  const tabButton = (value) => tabs[value === 'write' ? 0 : 1];
  const dock = h('div', { class: 'page-dock page-dock-stack' },
    tools,
    h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Write or draw' }, tabs));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const body = {
      title: String(data.get('title')).trim(),
      body: String(data.get('body')).trim(),
      drawing: sketch.getStrokes(),
      visibility: data.get('visibility'),
    };
    save.disabled = true;
    try {
      if (diary) await api(`/diaries/${diary.id}`, { method: 'PATCH', body });
      else await api(`/places/${placeId}/diaries`, { method: 'POST', body });
      toast(diary ? 'Diary saved' : 'Diary published');
      location.hash = `#/places/${placeId}?mode=play`;
    } catch (err) {
      showErrors(form, err);
      if (err.status !== 400) toastError(err);
    } finally {
      save.disabled = false;
    }
  });

  root.replaceChildren(
    h('p', {}, h('a', { href: `#/places/${placeId}?mode=play` }, `← ${place.properties.name}`)),
    h('h1', {}, diary ? 'Edit diary' : `Diary · ${place.properties.name}`),
    form, dock);
}

export function destroy() {
  sketch?.destroy();
  sketch = null;
}
