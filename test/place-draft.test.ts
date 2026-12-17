import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newDraft, nearbyPlaces, openDrafts, restoreDraft, reviewPlace, type PlaceDraft } from '../src/place-draft.ts';
import { formatPlaces, validatePlaces, type Place } from '../src/places.ts';

const library: Place = {
  type: 'Feature',
  properties: {
    id: 'library', name: 'Central Library', category: 'academic',
    osm: 'way/123', aliases: ['MGCL'], opening_hours: '24/7',
  },
  geometry: { type: 'Point', coordinates: [77.895, 29.866] },
};
const draft: PlaceDraft = {
  ...newDraft(), name: 'Arts & Crafts', id: 'arts', category: 'student-life',
  pin: [77.89612345, 29.8667778], source: 'visit', confirmed: true,
};

test('a pasted entry matches the canonical file before, between and after existing places', () => {
  const sports: Place = {
    ...library,
    properties: { ...library.properties, id: 'sports', name: 'Sports Ground', osm: 'node/2', aliases: [] },
    geometry: { type: 'Point', coordinates: [77.893, 29.868] },
  };
  const places = [library, sports];
  const lines = formatPlaces({ type: 'FeatureCollection', features: places }).split('\n');
  for (const [id, index] of [['arts', 1], ['pool', 2], ['zoo', 3]] as const) {
    const { result } = reviewPlace({ ...draft, id }, places);
    assert.ok(result);
    const pasted = [...lines];
    if (index === 3) pasted.splice(2, 1, result.snippet);
    else pasted.splice(index, 0, result.snippet);
    assert.equal(pasted.join('\n'), result.file);
    const data = JSON.parse(result.file);
    assert.deepEqual(validatePlaces(data), []);
    assert.equal(formatPlaces(data), result.file);
    assert.deepEqual(data.features[index - 1].geometry.coordinates, [77.896123, 29.866778]);
    assert.equal(data.features[index - 1].properties.osm, undefined);
  }
});

test('a request fills the existing issue form and keeps special characters in the right fields', () => {
  const { result } = reviewPlace({ ...draft, source: 'osm', osm: 'node/234' }, []);
  assert.ok(result);
  const params = new URL(result.url).searchParams;
  assert.equal(params.get('template'), 'place.yml');
  assert.equal(params.get('place'), draft.name);
  assert.equal(params.get('problem'), "It's missing");
  assert.equal(params.get('details'), result.details);
  assert.match(result.details, /openstreetmap.org\/node\/234/);
});

test('corrections keep the original ID, aliases, hours and OSM reference without mutating the map', () => {
  const edit = { ...newDraft(library), source: 'visit', confirmed: true, id: 'changed', name: 'New name' };
  const { result } = reviewPlace(edit, [library]);
  assert.ok(result);
  assert.deepEqual(JSON.parse(result.snippet).properties, { ...library.properties, name: 'New name' });
  assert.equal(JSON.parse(result.file).features.length, 1);
  assert.equal(library.properties.name, 'Central Library');
  assert.equal(new URL(result.url).searchParams.get('problem'), 'Its name or category is wrong');
  const moved = reviewPlace({ ...edit, pin: draft.pin }, [library]).result!;
  assert.equal(new URL(moved.url).searchParams.get('problem'), "It's in the wrong spot");
  assert.deepEqual(nearbyPlaces(edit, [library]), []);
});

test('missing details, invalid coordinates and disallowed sources have field errors', () => {
  const empty = reviewPlace(newDraft(), []);
  assert.equal(empty.result, undefined);
  assert.deepEqual(Object.keys(empty.errors).sort(), ['category', 'confirmed', 'id', 'name', 'pin', 'source']);
  const bad = reviewPlace({
    ...draft, name: ' ', id: '-bad', category: 'other', pin: [29.86, 77.89], source: 'Google Maps',
  }, []);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['category', 'id', 'name', 'pin', 'source']);
  for (const osm of ['', 'node/0', 'way/123', '123']) {
    assert.ok(reviewPlace({ ...draft, source: 'osm', osm }, [library]).errors.osm);
  }
});

test('duplicates are caught by ID, OSM reference and nearby names or aliases', () => {
  assert.ok(reviewPlace({ ...draft, id: 'library' }, [library]).errors.id);
  assert.ok(reviewPlace({ ...draft, osm: 'way/123' }, [library]).errors.osm);
  const near: PlaceDraft = { ...draft, pin: [77.8951, 29.866] };
  assert.deepEqual(nearbyPlaces(near, [library]), [library]);
  assert.deepEqual(nearbyPlaces(draft, [library]), []);
  for (const name of ['CENTRAL library', 'M.G.C.L.']) {
    assert.ok(reviewPlace({ ...near, name }, [library]).errors.name);
  }
});

test('drafts survive reload, ignoring broken data and corrections for a deleted place', () => {
  assert.deepEqual(restoreDraft(JSON.stringify(draft), []), draft);
  assert.deepEqual(restoreDraft(JSON.stringify(newDraft()), []), newDraft());
  for (const text of ['{', 'null', '{}', JSON.stringify({ ...draft, pin: [1] }), JSON.stringify(newDraft(library))]) {
    assert.equal(restoreDraft(text, []), null);
  }
});

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

test('switching and reloading keep the new place and both corrections independent', () => {
  const post = { ...library, properties: { ...library.properties, id: 'post-office', name: 'Post Office' } };
  const db = memoryStorage();
  const open = () => openDrafts([library, post], () => db);
  const drafts = open();
  const correction = { ...newDraft(library), name: 'Library Annex', source: 'osm', confirmed: true };
  const moved = { ...newDraft(post), pin: draft.pin };
  drafts.save(draft);
  drafts.save(correction);
  const before = [...db.data];
  assert.equal(drafts.get('post-office'), undefined);
  assert.deepEqual([...db.data], before);
  drafts.save(moved);
  assert.deepEqual(drafts.get(''), draft);
  assert.deepEqual(drafts.get('library'), correction);
  drafts.save({ ...draft, id: 'garden' });
  const restored = open();
  assert.equal(restored.latest?.id, 'garden');
  assert.deepEqual(restored.get('post-office'), moved);
  assert.deepEqual(restored.get('library'), correction);
  restored.discard('library');
  const remaining = open();
  assert.equal(remaining.get('library'), undefined);
  assert.deepEqual(remaining.get('post-office'), moved);
  assert.equal(remaining.get('')?.id, 'garden');
  remaining.discard('');
  assert.deepEqual(open().latest, moved);
});

const legacyKey = 'naksha.place-draft.v1';
const storageKey = 'naksha.place-draft.v2';

test('migration preserves a v1 correction and discard never resurrects it', () => {
  const db = memoryStorage();
  const correction = newDraft(library);
  db.setItem(legacyKey, JSON.stringify(correction));
  const open = () => openDrafts([library], () => db);
  assert.deepEqual(open().latest, correction);
  assert.equal(db.getItem(legacyKey), null);
  assert.deepEqual(open().get('library'), correction);
  open().discard('library');
  assert.equal(open().latest, undefined);
});

test('failed migration keeps v1 and allows switching in memory even without storage', () => {
  const db = memoryStorage();
  db.setItem(legacyKey, JSON.stringify(draft));
  const fail = () => { throw new Error('Unavailable'); };
  const drafts = openDrafts([library], () => ({ ...db, setItem: fail }));
  assert.equal(drafts.available, false);
  assert.equal(db.getItem(legacyKey), JSON.stringify(draft));
  drafts.save(newDraft(library));
  assert.deepEqual(drafts.get(''), draft);
  const blocked = openDrafts([], fail);
  blocked.save(draft);
  assert.equal(blocked.available, false);
  assert.deepEqual(blocked.get(''), draft);
  blocked.discard('');
  assert.equal(blocked.latest, undefined);
});

test('broken JSON, invalid pins and deleted places do not prevent recovery', () => {
  const db = memoryStorage();
  db.setItem(storageKey, '{');
  const open = () => openDrafts([], () => db);
  assert.equal(open().latest, undefined);
  db.setItem(storageKey, JSON.stringify([draft, null, { ...draft, pin: [999, 0] }, newDraft(library)]));
  assert.deepEqual(open().latest, draft);
});
