import { isOnCampus, type LngLat } from './campus.ts';
import { CATEGORIES, isCategory } from './categories.ts';
import { osmUrl } from './osm.ts';
import { formatPlaces, ID_PATTERN, OSM_PATTERN, validatePlaces, type Place, type PlaceCollection } from './places.ts';
import { normalizePlaceQuery } from './search.ts';

export interface PlaceDraft {
  original: string;
  name: string;
  id: string;
  category: string;
  source: string;
  osm: string;
  confirmed: boolean;
  pin: LngLat | null;
}

export function newDraft(place?: Place): PlaceDraft {
  const p = place?.properties;
  return {
    original: p?.id ?? '',
    name: p?.name ?? '',
    id: p?.id ?? '',
    category: p?.category ?? '',
    source: '',
    osm: p?.osm ?? '',
    confirmed: false,
    pin: place?.geometry.coordinates ?? null,
  };
}

export function restoreDraft(text: string, places: Place[]): PlaceDraft | null {
  try {
    return validDraft(JSON.parse(text), places);
  } catch {
    return null;
  }
}

function validDraft(d: any, places: Place[]): PlaceDraft | null {
  if (!d || !['original', 'name', 'id', 'category', 'source', 'osm'].every(key => typeof d[key] === 'string')) return null;
  if (typeof d.confirmed !== 'boolean' || (d.original && !places.some(p => p.properties.id === d.original))) return null;
  if (d.pin !== null && !(Array.isArray(d.pin) && d.pin.length === 2 && d.pin.every(Number.isFinite)
    && Math.abs(d.pin[0]) <= 180 && Math.abs(d.pin[1]) <= 90)) return null;
  return d;
}

const storageKey = 'naksha.place-draft.v2';
const legacyKey = 'naksha.place-draft.v1';

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function openDrafts(places: Place[], storage: () => DraftStorage = () => localStorage) {
  // The empty original belongs to the new place, even as its editable ID changes.
  // Map insertion order keeps the most recently edited draft last.
  const drafts = new Map<string, PlaceDraft>();
  let available = true;
  let store: DraftStorage | undefined;

  function persist(): void {
    if (!store) return;
    try {
      store.setItem(storageKey, JSON.stringify([...drafts.values()]));
      available = true;
    } catch {
      available = false;
    }
  }

  try {
    const db = storage();
    const raw = db.getItem(storageKey);
    const legacy = raw === null ? restoreDraft(db.getItem(legacyKey) ?? 'null', places) : null;
    store = db;
    if (legacy) {
      drafts.set(legacy.original, legacy);
      persist();
      if (available) db.removeItem(legacyKey);
    } else if (raw) {
      const entries = JSON.parse(raw);
      if (Array.isArray(entries)) {
        for (const entry of entries) {
          const draft = validDraft(entry, places);
          if (draft) drafts.set(draft.original, draft);
        }
      }
    }
  } catch {
    available = false;
  }

  return {
    get available() { return available; },
    get latest() { return [...drafts.values()].at(-1); },
    get(original: string) { return drafts.get(original); },
    save(draft: PlaceDraft) {
      drafts.delete(draft.original);
      drafts.set(draft.original, draft);
      persist();
    },
    discard(original: string) {
      if (drafts.delete(original)) persist();
    },
  };
}

export function nearbyPlaces(draft: PlaceDraft, places: Place[]): Place[] {
  if (!draft.pin) return [];
  const [lng, lat] = draft.pin;
  const metresPerDegree = 111320;
  const east = metresPerDegree * Math.cos(lat * Math.PI / 180);
  return places.filter(place => {
    const [x, y] = place.geometry.coordinates;
    return place.properties.id !== draft.original && Math.hypot((x - lng) * east, (y - lat) * metresPerDegree) <= 100;
  });
}

type Errors = Partial<Record<keyof PlaceDraft, string>>;

export function reviewPlace(draft: PlaceDraft, places: Place[]) {
  const errors: Errors = {};
  const original = places.find(p => p.properties.id === draft.original);
  const others = places.filter(p => p !== original);
  const id = original?.properties.id ?? draft.id.trim();
  const name = draft.name.trim();
  const osm = draft.osm.trim();
  const { category, pin, source } = draft;

  if (draft.original && !original) errors.original = 'This place is no longer on the map. Choose another place.';
  if (!pin) errors.pin = 'Tap the map or use its centre to place the pin.';
  else if (!isOnCampus(pin)) errors.pin = 'Move the pin inside the IIT Roorkee campus.';
  if (!name) errors.name = 'Enter the name on the building or sign.';
  else if (nearbyPlaces(draft, others).some(({ properties: p }) =>
    [p.name, ...(p.aliases ?? [])].some(value => normalizePlaceQuery(value) === normalizePlaceQuery(name)),
  )) {
    errors.name = 'A place with this name is nearby. Select it above to make a correction.';
  }
  if (!ID_PATTERN.test(id)) errors.id = 'Use lowercase letters, numbers and single hyphens, like central-library.';
  else if (others.some(p => p.properties.id === id)) errors.id = 'This ID is taken. Choose another or correct the existing place.';
  if (!isCategory(category)) errors.category = 'Choose the kind of place.';
  if (source !== 'visit' && source !== 'osm') errors.source = 'Choose how you know this place.';
  if ((osm || source === 'osm') && !OSM_PATTERN.test(osm)) {
    errors.osm = 'Enter the type and number from OpenStreetMap, like way/289730185.';
  } else if (osm && others.some(p => p.properties.osm === osm)) {
    errors.osm = 'That OpenStreetMap feature is already on the map. Select it above to correct it.';
  }
  if (!draft.confirmed) errors.confirmed = 'Please confirm the source before continuing.';
  if (Object.keys(errors).length || !pin || !isCategory(category)) return { errors };

  const place: Place = {
    type: 'Feature',
    properties: { ...original?.properties, id, name, category, osm: osm || undefined },
    geometry: { type: 'Point', coordinates: pin },
  };
  const collection: PlaceCollection = { type: 'FeatureCollection', features: [...others, place] };
  const [problem] = validatePlaces(collection);
  if (problem) return { errors: { original: problem } as Errors };

  const file = formatPlaces(collection);
  const lines = file.split('\n').slice(1, -2);
  const ids = lines.map(line => JSON.parse(line.replace(/,$/, '')).properties.id as string);
  const index = ids.indexOf(id);
  let snippet = lines[index]!;
  let instruction = `Replace the line for “${id}”.`;
  if (!original) {
    if (ids[index + 1]) instruction = `Insert before the line for “${ids[index + 1]}”.`;
    else if (index === 0) instruction = 'Insert inside the empty features list.';
    else {
      instruction = `Replace the last place (“${ids[index - 1]}”) with both lines.`;
      snippet = lines[index - 1] + '\n' + snippet;
    }
  }

  const moved = original && original.geometry.coordinates.some((n, i) => n !== pin[i]);
  const title = original ? `Correct ${original.properties.name}` : `Add ${name}`;
  const details = [
    original ? `Correction for ${original.properties.name} (${id})` : 'Missing place',
    `Name: ${name}`,
    `Category: ${CATEGORIES[category].label}`,
    `Latitude: ${pin[1].toFixed(6)}, longitude: ${pin[0].toFixed(6)}`,
    `Source: ${source === 'visit' ? 'Personal visit' : 'OpenStreetMap'}`,
    osmUrl(osm),
  ].filter(Boolean).join('\n');
  const query = new URLSearchParams({
    template: 'place.yml', title, place: original?.properties.name ?? name,
    problem: !original ? "It's missing" : moved ? "It's in the wrong spot" : 'Its name or category is wrong',
    details,
  });
  const url = `https://github.com/IMGIITRoorkee/mergefest-naksha/issues/new?${query}`;
  return { errors, result: { file, snippet, instruction, details, url } };
}
