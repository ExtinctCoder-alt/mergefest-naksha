import { Marker, type Map as MapLibreMap, type MapMouseEvent } from 'maplibre-gl';
import type { LngLat } from './campus.ts';
import { CATEGORIES } from './categories.ts';
import { nearbyPlaces, newDraft, restoreDraft, reviewPlace, type PlaceDraft } from './place-draft.ts';
import { nameToId, type Place } from './places.ts';
import markup from './place-editor.html?raw';
import './place-editor.css';

const storageKey = 'naksha.place-draft.v1';

export function openPlaceEditor(map: MapLibreMap, places: Place[], onClose: () => void): void {
  const editor = document.createElement('aside');
  editor.id = 'place-editor';
  editor.setAttribute('aria-label', 'Place editor');
  editor.innerHTML = markup;
  document.body.append(editor);
  map.resize();

  const get = <T extends HTMLElement = HTMLElement>(selector: string) => editor.querySelector<T>(selector)!;
  const form = get<HTMLFormElement>('form');
  const review = get('#review');
  const saved = get('#saved');
  const original = get<HTMLSelectElement>('#original');
  const name = get<HTMLInputElement>('#name');
  const id = get<HTMLInputElement>('#id');
  const category = get<HTMLSelectElement>('#category');
  const source = get<HTMLSelectElement>('#source');
  const osm = get<HTMLInputElement>('#osm');
  const confirmed = get<HTMLInputElement>('#confirmed');
  const centre = get('#pin');
  const toggle = get('#toggle-sheet');
  const marker = new Marker({ draggable: true, color: '#cf4626' });
  let pin: LngLat | null = null;
  let automaticId = true;

  for (const { properties: p } of places) get('optgroup').append(new Option(p.name, p.id));
  for (const [key, info] of Object.entries(CATEGORIES)) category.add(new Option(info.label, key));

  function draft(): PlaceDraft {
    return {
      original: original.value, name: name.value, id: id.value, category: category.value,
      source: source.value, osm: osm.value, confirmed: confirmed.checked, pin,
    };
  }

  function save(discard = false): void {
    try {
      if (discard) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(draft()));
      saved.textContent = discard ? 'Draft discarded' : 'Saved on this device';
    } catch {
      saved.textContent = 'Storage unavailable. Keep this tab open.';
    }
  }

  function showErrors(errors: Partial<Record<keyof PlaceDraft, string>>): void {
    for (const field of [original, centre, name, category, id, source, osm, confirmed]) {
      const message = errors[field.id as keyof PlaceDraft];
      const errorId = 'error-' + field.id;
      editor.querySelector('#' + errorId)?.remove();
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-errormessage');
      if (message) {
        const error = document.createElement('span');
        error.className = 'field-error';
        error.id = errorId;
        error.textContent = message;
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-errormessage', errorId);
        (field.closest('label') ?? field).after(error);
      }
    }
  }

  function expand(expanded: boolean): void {
    editor.classList.toggle('collapsed', !expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.textContent = expanded ? 'Hide form' : 'Show form';
    map.resize();
    if (pin && expanded) map.setCenter(pin);
  }
  toggle.onclick = () => expand(editor.classList.contains('collapsed'));

  function showForm(): void {
    review.hidden = true;
    form.hidden = false;
    marker.setDraggable(true);
    get('#editor-content').scrollTop = 0;
  }

  function position(point: LngLat | null): void {
    pin = point;
    if (pin) {
      marker.setLngLat(pin);
      if (!marker.getElement().isConnected) marker.addTo(map);
    } else marker.remove();
    get('#position').textContent = pin ? `${pin[1].toFixed(6)}° N, ${pin[0].toFixed(6)}° E` : 'Tap the map to drop a pin';
    const nearby = nearbyPlaces(draft(), places);
    get('#nearby').textContent = nearby.length ? 'Within 100 m: ' + nearby.map(p => p.properties.name).join(', ') : '';
  }

  function load(d: PlaceDraft): void {
    showForm();
    showErrors({});
    original.value = d.original;
    get('h2').textContent = d.original ? 'Correct a place' : 'Add a place';
    name.value = d.name;
    id.value = d.id;
    id.readOnly = !!d.original;
    automaticId = !d.original && d.id === nameToId(d.name);
    category.value = d.category;
    source.value = d.source;
    osm.value = d.osm;
    get('#osm-field').hidden = source.value !== 'osm' && !osm.value;
    confirmed.checked = d.confirmed;
    position(d.pin);
    if (pin) map.jumpTo({ center: pin, zoom: Math.max(map.getZoom(), 17) });
  }

  function changed(): void {
    if (editor.querySelector('[aria-invalid]')) showErrors(reviewPlace(draft(), places).errors);
    save();
  }
  form.oninput = event => {
    if (event.target === original) {
      load(newDraft(places.find(p => p.properties.id === original.value)));
    } else if (event.target === name && automaticId) {
      id.value = nameToId(name.value);
    } else if (event.target === id) {
      automaticId = !id.value || id.value === nameToId(name.value);
    } else if (event.target === source) {
      confirmed.checked = false;
      get('#osm-field').hidden = source.value !== 'osm' && !osm.value;
    }
    changed();
  };

  function drop(point: LngLat): void {
    position(point);
    changed();
  }
  function clickMap(event: MapMouseEvent): void {
    if (!form.hidden && !marker.getElement().contains(event.originalEvent.target as Node)) drop(event.lngLat.toArray());
  }
  map.on('click', clickMap);
  marker.on('dragend', () => drop(marker.getLngLat().toArray()));
  centre.onclick = () => drop(map.getCenter().toArray());
  centre.onkeydown = event => {
    const steps: Record<string, LngLat> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    const [x, y] = pin ?? map.getCenter().toArray();
    const degrees = (event.shiftKey ? 0.5 : 5) / 111320;
    drop([x + step[0] * degrees / Math.cos(y * Math.PI / 180), y + step[1] * degrees]);
    if (pin && !map.getBounds().contains(pin)) map.setCenter(pin);
  };

  const fallback = get<HTMLTextAreaElement>('textarea');
  const status = get('#review [role=status]');
  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      fallback.hidden = true;
      status.textContent = 'Copied to clipboard.';
    } catch {
      fallback.value = text;
      fallback.hidden = false;
      fallback.select();
      status.textContent = 'Copy the selected text manually.';
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    const { errors, result } = reviewPlace(draft(), places);
    showErrors(errors);
    if (!result) {
      get('[aria-invalid]').focus();
      return;
    }
    form.hidden = true;
    review.hidden = false;
    marker.setDraggable(false);
    if (pin) map.setCenter(pin);
    get('#details').textContent = result.details;
    get('#instruction').textContent = result.instruction;
    get<HTMLAnchorElement>('a').href = result.url;
    get('#copy-entry').onclick = () => copy(result.snippet);
    get('#copy-request').onclick = () => copy(result.details);
    get('#download').onclick = () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([result.file], { type: 'application/geo+json' }));
      link.download = 'places.geojson';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    status.textContent = '';
    fallback.hidden = true;
    get('#editor-content').scrollTop = 0;
    get('h3').focus();
  };
  get('#edit').onclick = () => {
    showForm();
    name.focus();
  };
  get('#discard').onclick = () => {
    load(newDraft());
    save(true);
    original.focus();
  };

  function close(): void {
    document.removeEventListener('keydown', escape);
    map.off('click', clickMap);
    marker.remove();
    editor.remove();
    map.resize();
    onClose();
  }
  function escape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (event.target instanceof Element && event.target.matches('input, select, textarea')) return;
    close();
  }
  get('#close-editor').onclick = close;
  document.addEventListener('keydown', escape);
  let restored = null;
  try {
    restored = restoreDraft(localStorage.getItem(storageKey) ?? 'null', places);
    if (restored) saved.textContent = 'Draft restored';
  } catch {
    saved.textContent = 'Storage unavailable. Keep this tab open.';
  }
  load(restored ?? newDraft());
  original.focus();
}
