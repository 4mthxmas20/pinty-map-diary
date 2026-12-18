import { api } from '../api.js';
import { h, categoryLabel, scoreOf, scoreText } from '../dom.js';
import { state, setUser, getMode, setMode } from '../state.js';
import { showLoading, showEmpty, showError, showContent } from '../states.js';
import { confirmDialog } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { placeDialog } from './placeForm.js';
import { POI_LAYERS, showPoisEarlier, poiInfo } from './basemapPois.js';

// Free basemap without an API key; the style keeps the OpenStreetMap attribution
const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const DEFAULT_CENTER = [114.18, 22.30];   // PolyU / Hung Hom
const RANK = { viewer: 1, editor: 2, owner: 3 };
// Up to this many places a map loads in one go. A bigger map loads only the
// area in view (plus a margin) and again after each pan or zoom.
export const MAX_PLACES = 500;
// Same pinned version as the preload in index.html
const MAPLIBRE_JS = 'https://unpkg.com/maplibre-gl@5.6.0/dist/maplibre-gl.js';
let mapLibreReady = null;

// MapLibre is ~800 KB of JavaScript. Running it only here keeps the app shell
// and the login check from waiting for it to be parsed on every page.
function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  mapLibreReady ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = MAPLIBRE_JS;
    script.onload = resolve;
    script.onerror = () => {
      mapLibreReady = null;
      reject(new Error('Could not load the map. Check your connection and try again.'));
    };
    document.head.append(script);
  });
  return mapLibreReady;
}

// Distance on the earth's surface in metres (the server uses PostGIS for the same)
function metresBetween([lng1, lat1], [lng2, lat2]) {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(a));
}

export function formatDistance(m) {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

const diaryText = (n) => (n ? `${n} ${n === 1 ? 'diary' : 'diaries'}` : 'No diaries yet');

let map = null;
let destroyed = false;
let cleanup = [];

export async function render(app, { mapId }) {
  destroyed = false;
  let info = null;
  let data = { type: 'FeatureCollection', features: [] };
  let placing = false;
  let popup = null;

  const title = h('h1', {}, 'Loading…');
  const meta = h('p', { class: 'muted' });
  const toolbar = h('div', { class: 'row' });
  const listBox = h('div', { class: 'spaced' });
  const sheetHandle = h('button', { class: 'sheet-handle', type: 'button', 'aria-label': 'Expand place list', 'aria-expanded': 'false' });
  const panel = h('aside', { class: 'side-panel', 'aria-label': 'Places' }, sheetHandle, title, meta, toolbar, listBox);
  const canvas = h('div', { class: 'map-canvas', role: 'region', 'aria-label': 'Map' });
  const mapBox = h('div', { class: 'map-container' }, canvas);
  app.append(h('div', { class: 'split' }, panel, mapBox));

  sheetHandle.addEventListener('click', () => {
    const expanded = panel.classList.toggle('expanded');
    sheetHandle.setAttribute('aria-expanded', String(expanded));
    sheetHandle.setAttribute('aria-label', expanded ? 'Collapse place list' : 'Expand place list');
  });

  showLoading(listBox, 4);

  // Ask the API for the map while the map library and basemap load
  const loading = Promise.all([api(`/maps/${mapId}`), api(`/maps/${mapId}/places?limit=${MAX_PLACES}`)]);
  loading.catch(() => {});   // handled below

  try {
    await loadMapLibre();
  } catch (err) {
    title.textContent = 'Map unavailable';
    showError(listBox, err, () => window.dispatchEvent(new HashChangeEvent('hashchange')));
    return;
  }
  if (destroyed) return;

  // Start the basemap (style, tiles, fonts) right away so it downloads in
  // parallel with the API calls instead of after them
  map = new maplibregl.Map({ container: canvas, style: BASEMAP_STYLE, center: DEFAULT_CENTER, zoom: 14 });
  map.addControl(new maplibregl.NavigationControl(), 'top-right');
  // Location (LBS): the blue dot, centring on the user, and distances in the list
  let here = null;           // [lng, lat] once the browser shares the location
  let addWhenLocated = null; // the button that asked to add a place at the user's location
  const geolocate = new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    trackUserLocation: false,
    fitBoundsOptions: { maxZoom: 16 },   // close enough to see nearby shops
  });
  map.addControl(geolocate, 'top-right');
  const styleLoaded = new Promise((resolve) => map.once('load', resolve));

  let areaMode = false;   // true for maps with more than MAX_PLACES places
  let mapTotal = 0;
  let mapExtent = null;
  let areaTotal = 0;      // places in the loaded area (may be more than were sent)
  try {
    const [{ data: mapRes }, { data: places }] = await loading;
    info = mapRes.map;
    data = places;
    areaMode = places.truncated === true;
    mapTotal = places.total ?? places.features.length;
    mapExtent = places.bbox || null;
    areaTotal = mapTotal;
  } catch (err) {
    title.textContent = 'Map unavailable';
    showError(listBox, err, () => window.dispatchEvent(new HashChangeEvent('hashchange')));
    return;
  }
  if (destroyed) return;
  state.currentMap = info;

  const canEdit = RANK[info.myRole] >= RANK.editor;
  const canDelete = (p) => info.myRole === 'owner' || (canEdit && p.createdBy === state.user.id);
  title.textContent = info.title;
  meta.textContent = `${info.visibility === 'shared' ? 'Shared' : 'Private'} map · you are ${{ owner: 'the owner', editor: 'an editor', viewer: 'a viewer' }[info.myRole]}`;

  // ---- Which ratings to show: friends only, or the anonymous public average ----
  let scope = state.user.ratingScope === 'everyone' ? 'everyone' : 'friends';
  const scopeButtons = [['friends', 'Friends'], ['everyone', 'Everyone']].map(([value, label]) => h('button', {
    type: 'button', role: 'radio', class: 'segment', dataset: { scope: value },
    onclick: () => setScope(value),
  }, label));
  const scopeControl = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Ratings to show' }, scopeButtons);
  // Mode switches live in a glass dock at the bottom of the map
  // Eat (ratings) or Play (diaries), also in the dock; the ratings switch only matters for Eat
  let mode = getMode();
  const modeButtons = [['eat', '🍜 Eat'], ['play', '🎨 Play']].map(([value, label]) => h('button', {
    type: 'button', role: 'radio', class: 'segment', dataset: { mode: value },
    onclick: () => setPlayMode(value),
  }, label));
  const modeControl = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Eat or play' }, modeButtons);
  mapBox.append(h('div', { class: 'mode-dock', role: 'toolbar', 'aria-label': 'Map modes' }, modeControl, scopeControl));
  const EAT_COLOUR = ['case',
    ['==', ['get', 'score'], null], '#8a8f98',
    ['interpolate', ['linear'], ['get', 'score'], 1, '#d7301f', 3, '#f4a62a', 5, '#1a9850']];
  // Places with diaries you can read are purple in Play mode
  const PLAY_COLOUR = ['case', ['>', ['get', 'diaryCount'], 0], '#962fbf', '#8a8f98'];
  function setPlayMode(value) {
    mode = value;
    setMode(value);
    modeButtons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === value)));
    scopeControl.hidden = value !== 'eat';
    popup?.remove();
    if (map.getLayer('places')) map.setPaintProperty('places', 'circle-color', value === 'play' ? PLAY_COLOUR : EAT_COLOUR);
    if (data.features.length) drawList();
  }
  function drawScope() {
    scopeButtons.forEach((b) => {
      const on = b.dataset.scope === scope;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  scopeControl.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    setScope(scope === 'friends' ? 'everyone' : 'friends');
    scopeControl.querySelector('[aria-checked="true"]').focus();
  });
  function setScope(value) {
    if (value === scope) return;
    scope = value;
    drawScope();
    refresh();
    popup?.remove();
    // Remembered per user, so every device opens with the last choice
    api('/me/preferences', { method: 'PATCH', body: { ratingScope: value } })
      .then(({ data: res }) => setUser(res.user))
      .catch(() => {});
  }
  drawScope();
  modeButtons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
  scopeControl.hidden = mode !== 'eat';
  // The map colours each point by this score
  const applyScores = () => data.features.forEach((f) => { f.properties.score = scoreOf(f.properties, scope); });

  // ---- Toolbar ----
  const addButton = h('button', { class: 'button button-primary', type: 'button', 'aria-pressed': 'false' }, 'Add place');
  const centreButton = h('button', { class: 'button', type: 'button' }, 'Add at map centre');
  const hereButton = h('button', { class: 'button', type: 'button' }, 'Add at my location');
  if (canEdit) toolbar.append(addButton, hereButton, centreButton);
  toolbar.append(h('a', { class: 'button', href: `#/maps/${info.id}/settings` }, info.myRole === 'owner' ? 'Settings' : 'Members'));

  const setPlacing = (on) => {
    placing = on;
    addButton.setAttribute('aria-pressed', String(on));
    addButton.textContent = on ? 'Click the map… (Esc to cancel)' : 'Add place';
    mapBox.classList.toggle('placing', on);
  };
  addButton.addEventListener('click', () => setPlacing(!placing));
  const onKey = (e) => { if (e.key === 'Escape' && placing) setPlacing(false); };
  document.addEventListener('keydown', onKey);
  cleanup.push(() => document.removeEventListener('keydown', onKey));

  const addAt = (lngLat, returnFocus, defaults) => placeDialog({
    mapId: info.id,
    lngLat,
    defaults,
    returnFocus,
    onSaved: (feature) => {
      data.features.push(feature);
      refresh();
      toast(`Added “${feature.properties.name}”`);
      openPopup(feature);
    },
  });
  centreButton.addEventListener('click', () => addAt(map.getCenter(), centreButton));
  hereButton.addEventListener('click', () => {
    if (here) {
      addAt({ lng: here[0], lat: here[1] }, hereButton);
      return;
    }
    addWhenLocated = hereButton;
    geolocate.trigger();
  });

  // Once located: centre on the user (the control does that), then ask the
  // server for the places sorted by distance from here
  geolocate.on('geolocate', async ({ coords }) => {
    here = [coords.longitude, coords.latitude];
    if (addWhenLocated) {
      const button = addWhenLocated;
      addWhenLocated = null;
      addAt({ lng: here[0], lat: here[1] }, button);
    }
    if (areaMode) { refresh(); return; }   // the move to the user loads that area
    try {
      const { data: nearby } = await api(`/maps/${info.id}/places?near=${here[0].toFixed(6)},${here[1].toFixed(6)}`);
      if (destroyed) return;
      data = nearby;
      refresh();
    } catch {
      refresh();   // keep the old list, but still show distances computed here
    }
  });
  geolocate.on('error', (err) => {
    if (addWhenLocated) {
      addWhenLocated = null;
      toast(err.code === 1
        ? 'Location access is off. Allow it in your browser settings, or add the place on the map.'
        : 'Could not find your location. Try again, or add the place on the map.');
    }
  });

  // ---- Side list: a keyboard-friendly text alternative to the map ----
  function drawList() {
    if (!data.features.length) {
      showEmpty(listBox, canEdit ? 'This map has no places yet — add the first one.' : 'This map has no places yet.');
      return;
    }
    // Nearest first once we know where the user is, otherwise alphabetical
    const sorted = [...data.features].sort((a, b) => (here
      ? a.properties.distanceM - b.properties.distanceM
      : a.properties.name.localeCompare(b.properties.name)));
    const areaNote = areaMode && h('p', { class: 'muted area-note', role: 'status' }, areaTotal > data.features.length
      ? `Showing ${data.features.length} of ${areaTotal} places in this area (${mapTotal} on the map). Zoom in to see the rest.`
      : `${data.features.length} places in this area (${mapTotal} on the map). Move the map to see others.`);
    showContent(listBox, areaNote || '', h('ul', { class: 'list' }, sorted.map((f) => h('li', {},
      h('button', {
        class: 'place-button', type: 'button', dataset: { placeId: f.id },
        onclick: () => {
          map.flyTo({ center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), 16) });
          openPopup(f);
        },
      },
      h('span', { class: 'name' }, f.properties.name),
      h('span', { class: 'meta' }, [
        here && `${formatDistance(f.properties.distanceM)} · `,
        mode === 'play'
          ? `${categoryLabel(f.properties.category)} · ${diaryText(f.properties.diaryCount)}`
          : `${categoryLabel(f.properties.category)} · ${scoreText(f.properties, scope)} · ${f.properties.entryCount} ${f.properties.entryCount === 1 ? 'entry' : 'entries'}`,
      ].filter(Boolean).join('')))))));
  }

  // Large maps: load the places in view, with a quarter-screen margin so small
  // pans need no new request. Only the latest request is applied.
  let areaRequest = 0;
  let loadedArea = null;
  async function loadArea() {
    const b = map.getBounds();
    const inside = loadedArea && b.getWest() >= loadedArea[0] && b.getSouth() >= loadedArea[1]
      && b.getEast() <= loadedArea[2] && b.getNorth() <= loadedArea[3];
    if (inside && areaTotal <= data.features.length) return;   // everything here is already loaded
    const dx = (b.getEast() - b.getWest()) / 4;
    const dy = (b.getNorth() - b.getSouth()) / 4;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const area = [clamp(b.getWest() - dx, -180, 180), clamp(b.getSouth() - dy, -90, 90),
      clamp(b.getEast() + dx, -180, 180), clamp(b.getNorth() + dy, -90, 90)];
    const id = ++areaRequest;
    try {
      const { data: found } = await api(`/maps/${info.id}/places?bbox=${area.map((n) => n.toFixed(5)).join(',')}&limit=${MAX_PLACES}`);
      if (destroyed || id !== areaRequest) return;
      data = found;
      loadedArea = area;
      areaTotal = found.total ?? found.features.length;
      refresh();
    } catch (err) {
      if (id === areaRequest) toastError(err);
    }
  }

  function refresh() {
    applyScores();
    // Places added or dragged since the server sorted them need a fresh distance
    if (here) data.features.forEach((f) => { f.properties.distanceM = metresBetween(here, f.geometry.coordinates); });
    map.getSource('places')?.setData(data);
    drawList();
  }

  // ---- Basemap POIs (shops, restaurants, stations…): tap to see, pin in one step ----
  function openPoiPopup(poi) {
    const spot = poiInfo(poi);
    if (!spot.name) return;
    const coords = [spot.lngLat.lng, spot.lngLat.lat];
    // Already pinned here? Point to it instead of offering a duplicate
    const existing = data.features.find((f) => f.properties.name === spot.name
      && metresBetween(f.geometry.coordinates, coords) < 50);
    const distance = here ? `${formatDistance(metresBetween(here, coords))} away · ` : '';
    const content = h('div', { class: 'popup' },
      h('h3', {}, spot.name),
      spot.altName && h('p', { class: 'popup-alt' }, spot.altName),
      h('p', {}, `${distance}${spot.kind}`),
      h('div', { class: 'row' },
        existing
          ? h('button', { class: 'button button-small button-primary', type: 'button', onclick: () => openPopup(existing) }, 'Already on this map')
          : canEdit && h('button', {
            class: 'button button-small button-primary', type: 'button',
            onclick: () => {
              popup?.remove();
              addAt(spot.lngLat, () => listBox, { name: spot.name.slice(0, 80), category: spot.category });
            },
          }, 'Add to this map')),
      !existing && !canEdit && h('p', { class: 'muted' }, 'Only editors can add places to this map.'));
    popup?.remove();
    popup = new maplibregl.Popup({ offset: 12, maxWidth: '280px' })
      .setLngLat(coords)
      .setDOMContent(content)
      .addTo(map);
  }

  // ---- Popup (DOM content only, never HTML strings) ----
  function openPopup(feature) {
    const p = feature.properties;
    const content = h('div', { class: 'popup' },
      h('h3', {}, p.name),
      h('p', {}, `${here ? `${formatDistance(metresBetween(here, feature.geometry.coordinates))} away · ` : ''}${categoryLabel(p.category)} · ${mode === 'play' ? diaryText(p.diaryCount) : scoreText(p, scope)}`),
      h('div', { class: 'row' },
        mode === 'play'
          ? h('a', { class: 'button button-small button-primary', href: `#/places/${p.id}?mode=play` }, 'Open diaries')
          : h('a', { class: 'button button-small button-primary', href: `#/places/${p.id}?mode=eat` }, 'View entries'),
        canEdit && h('button', {
          class: 'button button-small', type: 'button',
          onclick: () => placeDialog({
            feature,
            returnFocus: () => listBox.querySelector(`[data-place-id="${feature.id}"]`),
            onSaved: (updated) => {
              Object.assign(feature, updated);
              refresh();
              openPopup(feature);
            },
          }),
        }, 'Edit'),
        canDelete(p) && h('button', {
          class: 'button button-small button-danger', type: 'button',
          onclick: async () => {
            const ok = await confirmDialog({ title: 'Delete place?', message: `“${p.name}” and all its entries will be deleted.`, confirmLabel: 'Delete', danger: true });
            if (!ok) return;
            try {
              await api(`/places/${p.id}`, { method: 'DELETE' });
              data.features = data.features.filter((f) => f.id !== feature.id);
              popup?.remove();
              refresh();
              toast('Place deleted');
            } catch (err) { toastError(err); }
          },
        }, 'Delete')),
      canEdit && h('p', { class: 'muted' }, 'Drag the point to move it.'));
    popup?.remove();
    popup = new maplibregl.Popup({ offset: 12, maxWidth: '280px' })
      .setLngLat(feature.geometry.coordinates)
      .setDOMContent(content)
      .addTo(map);
  }

  // ---- Map layers (the basemap itself started loading at the top of render) ----
  styleLoaded.then(() => {
    if (destroyed) return;
    applyScores();
    map.addSource('places', { type: 'geojson', data });
    map.addLayer({
      id: 'places',
      type: 'circle',
      source: 'places',
      paint: {
        'circle-radius': 9,
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
        // Red for 1, green for 5, grey when there is no score yet in the current view
        'circle-color': mode === 'play' ? PLAY_COLOUR : EAT_COLOUR,
      },
    });
    map.addLayer({
      id: 'place-labels',
      type: 'symbol',
      source: 'places',
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-offset': [0, 1.3],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: { 'text-color': '#1f1d1a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
    });

    if (areaMode && mapExtent) {
      map.fitBounds([[mapExtent[0], mapExtent[1]], [mapExtent[2], mapExtent[3]]], { padding: 60, maxZoom: 16, duration: 0 });
    } else if (data.features.length) {
      const bounds = new maplibregl.LngLatBounds();
      data.features.forEach((f) => bounds.extend(f.geometry.coordinates));
      map.fitBounds(bounds, { padding: 60, maxZoom: 16, duration: 0 });
    }
    // The first response already holds a sample of the whole map in view;
    // load by area from the first pan or zoom on
    if (areaMode) map.on('moveend', loadArea);

    map.on('click', (e) => {
      if (placing) {
        setPlacing(false);
        addAt(e.lngLat, addButton);
        return;
      }
      const hit = map.queryRenderedFeatures(e.point, { layers: ['places'] })[0];
      if (hit) {
        openPopup(data.features.find((f) => f.id === hit.id) || hit);
        return;
      }
      const poi = map.queryRenderedFeatures(e.point, { layers: POI_LAYERS.filter((id) => map.getLayer(id)) })[0];
      if (poi) openPoiPopup(poi);
    });

    // Shops and landmarks from the basemap are tappable, like on Google Maps
    showPoisEarlier(map);
    const poiLayers = POI_LAYERS.filter((id) => map.getLayer(id));
    poiLayers.forEach((id) => {
      map.on('mouseenter', id, () => { if (!placing) map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { if (!placing) map.getCanvas().style.cursor = ''; });
    });

    if (canEdit) enableDragging();
    else {
      map.on('mouseenter', 'places', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'places', () => { map.getCanvas().style.cursor = ''; });
    }
    // Lets automated tests wait until the layers and handlers exist
    mapBox.dataset.ready = 'true';

    // Find the user straight away: the browser asks for permission the first
    // time, then the map centres on them and the list sorts by distance
    if ('geolocation' in navigator) geolocate.trigger();
  });

  // Dragging, following the MapLibre drag-a-point example
  function enableDragging() {
    const mapCanvas = map.getCanvas();
    let dragged = null;
    let original = null;
    let moved = false;

    map.on('mouseenter', 'places', () => { if (!placing) mapCanvas.style.cursor = 'move'; });
    map.on('mouseleave', 'places', () => { if (!dragged) mapCanvas.style.cursor = ''; });

    const onMove = (e) => {
      if (!dragged) return;
      moved = true;
      mapCanvas.style.cursor = 'grabbing';
      dragged.geometry.coordinates = [e.lngLat.lng, e.lngLat.lat];
      map.getSource('places').setData(data);
    };

    const onUp = async () => {
      map.off('mousemove', onMove);
      map.off('touchmove', onMove);
      mapCanvas.style.cursor = '';
      const feature = dragged;
      dragged = null;
      if (!feature || !moved) return;
      const [lng, lat] = feature.geometry.coordinates;
      popup?.remove();
      try {
        const { data: updated } = await api(`/places/${feature.id}`, { method: 'PATCH', body: { lng, lat } });
        Object.assign(feature, updated);
        refresh();
        toast(`Moved “${feature.properties.name}”`);
      } catch (err) {
        feature.geometry.coordinates = original;
        refresh();
        toastError(err);
      }
    };

    const onDown = (e) => {
      if (placing) return;
      if (e.type === 'touchstart' && e.points.length !== 1) return;
      if (e.type === 'mousedown' && e.originalEvent.button !== 0) return;
      const hit = e.features?.[0];
      dragged = hit && data.features.find((f) => f.id === hit.id);
      if (!dragged) return;
      e.preventDefault();   // stop the map from panning
      moved = false;
      original = [...dragged.geometry.coordinates];
      if (e.type === 'mousedown') {
        map.on('mousemove', onMove);
        map.once('mouseup', onUp);
      } else {
        map.on('touchmove', onMove);
        map.once('touchend', onUp);
      }
    };
    map.on('mousedown', 'places', onDown);
    map.on('touchstart', 'places', onDown);
  }

  drawList();
}

export function destroy() {
  destroyed = true;
  cleanup.forEach((fn) => fn());
  cleanup = [];
  if (map) {
    map.remove();   // frees the WebGL context
    map = null;
  }
  state.currentMap = null;
}
