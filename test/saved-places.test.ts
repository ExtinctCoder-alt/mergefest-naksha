import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePlaceId, type RetiredPlaceIds } from '../src/place-ids.ts';
import { resolveSavedSelection } from '../src/place-link.ts';
import type { Place } from '../src/places.ts';
import { openSavedPlaces, RECENT_LIMIT } from '../src/saved-places.ts';

const active = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'library']);

function memoryStorage(saved?: unknown) {
  let text = saved === undefined ? null : typeof saved === 'string' ? saved : JSON.stringify(saved);
  return {
    getItem: () => text,
    setItem: (_key: string, value: string) => {
      text = value;
    },
  };
}

function open(storage = memoryStorage(), retired: RetiredPlaceIds = {}) {
  const saved = openSavedPlaces((id) => resolvePlaceId(id, active, retired), () => storage);
  assert.ok(saved);
  return saved;
}

test('starts empty', () => {
  assert.deepEqual(open().list(), { starred: [], recent: [] });
});

test('lists recent places newest first', () => {
  const saved = open();
  for (const id of ['a', 'b', 'c']) saved.opened(id);
  assert.deepEqual(saved.list().recent, ['c', 'b', 'a']);
});

test('opening a place again moves it to the front without repeating it', () => {
  const saved = open();
  for (const id of ['a', 'b', 'c', 'a', 'a']) saved.opened(id);
  assert.deepEqual(saved.list().recent, ['a', 'c', 'b']);
});

test('keeps only the last five opened', () => {
  const saved = open();
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) saved.opened(id);
  assert.equal(RECENT_LIMIT, 5);
  assert.deepEqual(saved.list().recent, ['f', 'e', 'd', 'c', 'b']);
});

test('keeps starred places in the order they were starred', () => {
  const saved = open();
  for (const id of ['c', 'a', 'b']) saved.toggleStar(id);
  assert.deepEqual(saved.list().starred, ['c', 'a', 'b']);
  saved.toggleStar('a');
  assert.deepEqual(saved.list().starred, ['c', 'b']);
  assert.equal(saved.isStarred('a'), false);
  assert.equal(saved.isStarred('b'), true);
});

test('shows a starred place once, and among the recent ones again after un-starring', () => {
  const saved = open();
  saved.opened('a');
  saved.opened('b');
  saved.toggleStar('a');
  assert.deepEqual(saved.list(), { starred: ['a'], recent: ['b'] });
  saved.toggleStar('a');
  assert.deepEqual(saved.list(), { starred: [], recent: ['b', 'a'] });
});

test('clearing the recent places keeps the starred ones', () => {
  const saved = open();
  saved.opened('a');
  saved.opened('b');
  saved.toggleStar('a');
  saved.clearRecent();
  assert.deepEqual(saved.list(), { starred: ['a'], recent: [] });
  saved.toggleStar('a');
  assert.deepEqual(saved.list(), { starred: [], recent: [] });
});

test('survives a reload', () => {
  const storage = memoryStorage();
  const before = open(storage);
  before.toggleStar('a');
  before.opened('b');
  assert.deepEqual(open(storage).list(), { starred: ['a'], recent: ['b'] });
});

test('two open tabs keep each other\'s changes', () => {
  const storage = memoryStorage();
  const first = open(storage);
  const second = open(storage);
  first.toggleStar('a');
  second.toggleStar('b');
  assert.deepEqual(first.list().starred, ['a', 'b']);
});

test('follows retired ids and quietly drops removed and unknown ones', () => {
  const storage = memoryStorage({
    starred: ['old-library', 'demolished', 'a'],
    recent: ['demolished', 'b', 'never-existed', 'older-library'],
  });
  const retired = { 'older-library': 'old-library', 'old-library': 'library', demolished: { reason: 'Gone' } };
  const saved = open(storage, retired);
  assert.deepEqual(saved.list(), { starred: ['library', 'a'], recent: ['b'] });
  saved.toggleStar('library');
  assert.deepEqual(saved.list(), { starred: ['a'], recent: ['b', 'library'] });
});

test('a retired id and its replacement count as one place, and gone ones do not use up the limit', () => {
  const storage = memoryStorage({
    starred: ['library', 'old-library'],
    recent: ['gone', 'a', 'old-library', 'library', 'b', 'c', 'd', 'e'],
  });
  const saved = open(storage, { 'old-library': 'library', gone: { reason: 'Gone' } });
  assert.deepEqual(saved.list(), { starred: ['library'], recent: ['a', 'b', 'c', 'd'] });
});

test('ignores broken saved data', () => {
  for (const text of ['{', 'null', '[]', '"x"', '{"starred":"a","recent":[1,null,{}]}']) {
    assert.deepEqual(open(memoryStorage(text)).list(), { starred: [], recent: [] }, text);
  }
});

test('is unavailable when storage is blocked or cannot be written', () => {
  const blocked = () => {
    throw new DOMException('Blocked', 'SecurityError');
  };
  assert.equal(openSavedPlaces((id) => id, blocked), undefined);
  assert.equal(openSavedPlaces((id) => id, () => ({ getItem: () => null, setItem: blocked })), undefined);
});

test('keeps what was saved when storage fills up later', () => {
  let full = false;
  const memory = memoryStorage();
  const saved = open({
    getItem: memory.getItem,
    setItem: (key, value) => {
      if (full) throw new DOMException('Full', 'QuotaExceededError');
      memory.setItem(key, value);
    },
  });
  saved.toggleStar('a');
  full = true;
  saved.toggleStar('b');
  saved.opened('c');
  assert.deepEqual(saved.list(), { starred: ['a'], recent: [] });
});

const lab = 'building/way/12';
const annex = 'building/relation/12';

/** Like the page: `known` is empty until the building list has loaded. */
function openWithBuildings(storage: ReturnType<typeof memoryStorage>, page: { known?: Map<string, string>; places?: Place[] } = {}) {
  const saved = openSavedPlaces(
    (id) => resolveSavedSelection(id, page.places ?? [], (place) => resolvePlaceId(place, active, {}), page.known),
    () => storage,
  );
  assert.ok(saved);
  const load = (known: Map<string, string>) => {
    page.known = known;
    saved.updateNames((id) => known.get(id.replace('building/', '')));
  };
  return { saved, load };
}

test('data saved before buildings could be starred stays exactly as it was', () => {
  const before = JSON.stringify({ starred: ['b', 'a'], recent: ['c'] });
  const storage = memoryStorage(before);
  const { saved, load } = openWithBuildings(storage);
  assert.equal(storage.getItem(), before);
  load(new Map());
  assert.equal(storage.getItem(), before);
  assert.deepEqual(saved.list(), { starred: ['b', 'a'], recent: ['c'] });
});

test('keeps buildings and their names until the building list has loaded', () => {
  const storage = memoryStorage();
  const first = openWithBuildings(storage).saved;
  first.toggleStar('a');
  first.toggleStar(lab, 'Lab Block, West building');
  first.toggleStar(annex, 'Lab Block, East building');
  first.opened(lab, 'Lab Block, West building');

  // The list hasn't loaded, or couldn't. Saving something else must not lose the buildings.
  const { saved } = openWithBuildings(storage);
  saved.opened('b');
  assert.deepEqual(saved.list(), { starred: ['a', lab, annex], recent: ['b'] });
  assert.equal(saved.nameOf(lab), 'Lab Block, West building');
  assert.equal(saved.nameOf(annex), 'Lab Block, East building');
});

test('the loaded list renames buildings and drops the ones that are gone', () => {
  const storage = memoryStorage({ starred: ['a', lab, annex], recent: [annex], names: { [lab]: 'Lab Block', [annex]: 'Annex' } });
  const { saved, load } = openWithBuildings(storage);
  load(new Map([['way/12', 'New Lab']]));
  assert.deepEqual(saved.list(), { starred: ['a', lab], recent: [] });
  assert.deepEqual(JSON.parse(storage.getItem()!), { starred: ['a', lab], recent: [], names: { [lab]: 'New Lab' } });
});

test('a building added to the directory becomes that place, once', () => {
  const place = { properties: { id: 'library', name: 'Library', category: 'academic', osm: 'relation/1', buildings: ['way/12'] } } as Place;
  const storage = memoryStorage({ starred: [lab, 'library', 'a'], recent: ['b', lab], names: { [lab]: 'Lab Block' } });
  const { saved } = openWithBuildings(storage, { places: [place] });
  assert.deepEqual(saved.list(), { starred: ['library', 'a'], recent: ['b'] });
  assert.deepEqual(JSON.parse(storage.getItem()!), { starred: ['library', 'a'], recent: ['b', 'library'] });
});

test('forgets a building\'s name once it is neither starred nor recent', () => {
  const storage = memoryStorage();
  const { saved } = openWithBuildings(storage);
  saved.opened(lab, 'Lab Block');
  saved.clearRecent();
  assert.deepEqual(JSON.parse(storage.getItem()!), { starred: [], recent: [] });
});

test('ignores broken building ids and names', () => {
  const { saved } = openWithBuildings(memoryStorage({ starred: ['building/', 'building/node/1', lab], recent: [], names: { [lab]: 5 } }));
  assert.deepEqual(saved.list().starred, [lab]);
  assert.equal(saved.nameOf(lab), undefined);
});
