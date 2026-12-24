import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CampusEvent } from '../src/events.ts';
import { setUpPlaceSearch, type BuildingSearch, type ShowAllOnMap } from '../src/place-search.ts';
import type { Place } from '../src/places.ts';
import type { MappedBuilding } from '../src/buildings.ts';

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  id = '';
  hidden = false;
  textContent = '';
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  dataset: Record<string, string> = {};
  listeners = new Map<string, Listener[]>();

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ preventDefault() {}, ...event });
    }
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [...nodes];
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  scrollIntoView(): void {}
}

class FakeInput extends FakeElement {
  value = '';
  focused = false;

  focus(): void {
    this.focused = true;
  }
}

const samplePlaces: Place[] = [
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [77.896, 29.865] },
    properties: {
      id: 'new-lecture-hall-complex',
      name: 'New Lecture Hall Complex',
      category: 'academic',
      aliases: ['LHC'],
    },
  },
];

function createSearchFixture(showAllOnMap?: ShowAllOnMap, places: Place[] = samplePlaces, buildings?: BuildingSearch, rooms?: Parameters<typeof setUpPlaceSearch>[11],
  mapSearch?: Parameters<typeof setUpPlaceSearch>[12], events?: Parameters<typeof setUpPlaceSearch>[13],
  getStatus?: Parameters<typeof setUpPlaceSearch>[14]) {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: () => new FakeElement(),
  } as unknown as Document;

  const input = new FakeInput();
  const clearButton = new FakeElement();
  const list = new FakeElement();
  list.hidden = true;
  const status = new FakeElement();
  const chosen: Place[] = [];
  const digipins: string[] = [];

  setUpPlaceSearch(
    input as unknown as HTMLInputElement,
    clearButton as unknown as HTMLButtonElement,
    list as unknown as HTMLUListElement,
    status as unknown as HTMLParagraphElement,
    places,
    (place) => chosen.push(place),
    (code) => digipins.push(code),
    undefined,
    showAllOnMap,
    undefined,
    buildings,
    rooms,
    mapSearch,
    events,
    getStatus,
  );

  return {
    input,
    clearButton,
    list,
    status,
    chosen,
    digipins,
    cleanup() {
      globalThis.document = previousDocument;
    },
  };
}

const landmark = {
  name: 'Lecture Hall Shop', osm: 'node/20', kind: 'Landmark',
  geometry: { type: 'Point', coordinates: [77.896, 29.866] },
};

test('map search waits for typing, preserves selection and groups namesakes after buildings', async t => {
  let loads = 0;
  let selected = '';
  const { input, list, cleanup } = createSearchFixture(undefined, samplePlaces, {
    load: async () => [mapped], choose() {},
  }, undefined, {
    load: async () => { loads++; return [landmark, { ...landmark, osm: 'node/21' }]; },
    choose: row => { selected = row.osm; },
  });
  t.after(cleanup);
  input.dispatch('focus');
  input.value = ' ';
  input.dispatch('input');
  assert.equal(loads, 0);
  input.value = 'lecture';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'ArrowDown' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(input.attributes.get('aria-activedescendant'), list.children[0]!.id);
  assert.equal(list.children[1]!.attributes.get('aria-label'), 'Other mapped buildings');
  const group = list.children[2]!;
  assert.equal(group.attributes.get('aria-label'), 'Roads, paths and landmarks');
  assert.equal(group.children[2]!.children[0]!.textContent, 'Landmark 2 of 2');
  input.dispatch('keydown', { key: 'ArrowUp' });
  input.dispatch('keydown', { key: 'Enter' });
  assert.equal(selected, 'node/21');
  input.dispatch('input');
  assert.equal(loads, 1);
});

test('missing or malformed map search leaves directory results usable and can recover after Escape', async t => {
  let loads = 0;
  const { input, list, chosen, cleanup } = createSearchFixture(undefined, samplePlaces, undefined, undefined, {
    load: async () => {
      if (++loads === 1) throw new Error('unavailable');
      return loads === 2 ? [{}] : [landmark];
    },
    choose() {},
  });
  t.after(cleanup);
  for (let i = 0; i < 2; i++) {
    input.value = 'LHC';
    input.dispatch('input');
    await new Promise(resolve => setImmediate(resolve));
    input.dispatch('keydown', { key: 'Enter' });
  }
  assert.equal(chosen.length, 2);
  input.value = 'shop';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'Escape' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(list.hidden, true);
  input.dispatch('input');
  assert.equal(list.hidden, false);
  assert.equal(loads, 3);
});

const mapped = {
  name: 'Lecture Hall', osm: 'way/42',
  geometry: { type: 'Polygon', coordinates: [[[77.896, 29.866], [77.897, 29.866], [77.897, 29.867], [77.896, 29.866]]] },
} satisfies MappedBuilding;

test('first focus loads buildings after directory results without losing keyboard selection', async t => {
  let loads = 0;
  let selected = '';
  const { input, list, status, cleanup } = createSearchFixture(undefined, samplePlaces, {
    load: async () => { loads++; return [mapped]; },
    choose: building => { selected = building.osm; },
  });
  t.after(cleanup);
  assert.equal(loads, 0);
  input.dispatch('focus');
  input.value = 'lecture';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(status.textContent, '1 match');
  await Promise.resolve();
  assert.equal(loads, 1);
  assert.equal(status.textContent, '2 matches');
  assert.equal(input.attributes.get('aria-activedescendant'), list.children[0]!.id);
  assert.equal(list.children[1]!.attributes.get('aria-label'), 'Other mapped buildings');
  assert.equal(list.children[1]!.children[1]!.children[0]!.textContent, 'Building');
  input.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(input.attributes.get('aria-activedescendant'), 'building-result-way-42');
  input.dispatch('keydown', { key: 'Enter' });
  assert.equal(selected, 'way/42');
  assert.equal(input.value, 'Lecture Hall');
  assert.equal(list.hidden, true);
});

test('an index that arrives after Escape does not reopen the list', async t => {
  const { input, list, status, cleanup } = createSearchFixture(undefined, samplePlaces, { load: async () => [mapped], choose() {} });
  t.after(cleanup);
  input.dispatch('focus');
  input.value = 'lecture';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'Escape' });
  await Promise.resolve();
  assert.equal(list.hidden, true);
  assert.equal(status.textContent, '');
});

test('directory search still works when the index request fails', async t => {
  const { input, status, chosen, cleanup } = createSearchFixture(undefined, samplePlaces, {
    load: async () => { throw new Error('offline'); }, choose() {},
  });
  t.after(cleanup);
  input.dispatch('focus');
  input.value = 'Bose Block';
  input.dispatch('input');
  assert.equal(status.textContent, 'Searching mapped buildings…');
  await Promise.resolve();
  assert.equal(status.textContent, 'No matching places.');
  input.value = 'LHC';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'Enter' });
  assert.deepEqual(chosen, samplePlaces);
});

test('a failed index request is retried by the next search, and a loaded index is kept', async t => {
  let loads = 0;
  const { input, list, status, cleanup } = createSearchFixture(undefined, samplePlaces, {
    load: async () => {
      if (++loads === 1) throw new Error('offline');
      return [mapped];
    },
    choose() {},
  });
  t.after(cleanup);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  input.dispatch('focus');
  input.value = 'lecture hall';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'ArrowDown' });
  const [row] = list.children;
  await settle();
  // The failure leaves the rows and the highlighted one alone.
  assert.equal(list.children[0], row);
  assert.equal(input.attributes.get('aria-activedescendant'), row!.id);
  assert.equal(status.textContent, '1 match');

  input.dispatch('input');
  await settle();
  assert.equal(loads, 2);
  assert.equal(status.textContent, '2 matches');

  input.dispatch('focus');
  input.dispatch('input');
  await settle();
  assert.equal(loads, 2);
});

test('focusing the search again retries a failed index request', async t => {
  let loads = 0;
  const { input, cleanup } = createSearchFixture(undefined, samplePlaces, {
    load: async () => {
      if (++loads === 1) throw new Error('offline');
      return [mapped];
    },
    choose() {},
  });
  t.after(cleanup);
  for (let i = 0; i < 3; i++) {
    input.dispatch('focus');
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(loads, 2);
});

test('category results expose their label and count and support keyboard selection', () => {
  const { input, list, status, chosen, cleanup } = createSearchFixture();
  try {
    input.value = 'academic';
    input.dispatch('input');
    assert.equal(status.textContent, '1 match');
    assert.equal(list.children[0]!.children[0]!.textContent, 'Academic');
    input.dispatch('keydown', { key: 'ArrowDown' });
    assert.equal(input.attributes.get('aria-activedescendant'), list.children[0]!.id);
    input.dispatch('keydown', { key: 'Enter' });
    assert.deepEqual(chosen, samplePlaces);
    assert.equal(status.textContent, '');
  } finally {
    cleanup();
  }
});

test('clear button shows only when the search box has text', () => {
  const { input, clearButton, cleanup } = createSearchFixture();
  try {
    assert.equal(clearButton.hidden, true);

    input.value = 'LHC';
    input.dispatch('input');
    assert.equal(clearButton.hidden, false);

    input.value = '';
    input.dispatch('input');
    assert.equal(clearButton.hidden, true);
  } finally {
    cleanup();
  }
});

test('pressing clear empties the box, closes results, hides itself, and focuses the input', () => {
  const { input, clearButton, list, status, chosen, cleanup } = createSearchFixture();
  try {
    input.value = 'LHC';
    input.dispatch('input');
    assert.equal(list.hidden, false);
    assert.equal(list.children.length, 1);

    input.focused = false;
    clearButton.dispatch('click');

    assert.equal(input.value, '');
    assert.equal(clearButton.hidden, true);
    assert.equal(list.hidden, true);
    assert.equal(list.children.length, 0);
    assert.equal(input.attributes.get('aria-expanded'), 'false');
    assert.equal(status.textContent, '');
    assert.equal(input.focused, true);
    assert.equal(chosen.length, 0);
  } finally {
    cleanup();
  }
});

test('pressing clear removes the "No matching places." message and stays visible after choosing a place', () => {
  const { input, clearButton, list, status, chosen, cleanup } = createSearchFixture();
  try {
    input.value = 'nowhere';
    input.dispatch('input');
    assert.equal(status.textContent, 'No matching places.');
    assert.equal(clearButton.hidden, false);

    clearButton.dispatch('click');
    assert.equal(input.value, '');
    assert.equal(status.textContent, '');
    assert.equal(clearButton.hidden, true);
    assert.equal(input.focused, true);

    input.value = 'LHC';
    input.dispatch('input');
    list.children[0]!.dispatch('click');
    assert.equal(chosen.length, 1);
    assert.equal(input.value, 'New Lecture Hall Complex');
    assert.equal(clearButton.hidden, false);
  } finally {
    cleanup();
  }
});

test('a typed DIGIPIN is offered first and jumps to that spot', () => {
  const { input, list, status, digipins, cleanup } = createSearchFixture();
  try {
    input.value = 'cpm-235-jlkl';
    input.dispatch('input');
    assert.equal(status.textContent, '1 match');
    assert.equal(list.children[0]!.textContent, 'CPM 235J LKL');
    assert.equal(list.children[0]!.children[0]!.textContent, 'DIGIPIN');
    input.dispatch('keydown', { key: 'Enter' });
    assert.deepEqual(digipins, ['CPM235JLKL']);
    assert.equal(input.value, 'CPM 235J LKL');
  } finally {
    cleanup();
  }
});

test('text that only looks a bit like a DIGIPIN is searched as a place name', () => {
  const { input, list, status, digipins, cleanup } = createSearchFixture();
  try {
    // 0 and 1 aren't DIGIPIN symbols, and a code has exactly 10.
    for (const text of ['CPM235JLK0', 'CPM235JLK', 'CPM235JLKLL']) {
      input.value = text;
      input.dispatch('input');
      assert.equal(status.textContent, 'No matching places.');
      assert.equal(list.children.length, 0);
    }
    assert.deepEqual(digipins, []);
  } finally {
    cleanup();
  }
});

const bhawanPlaces: Place[] = [
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [77.8975, 29.8605] },
    properties: { id: 'govind-bhawan', name: 'Govind Bhawan', category: 'bhawan' },
  },
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [77.8971, 29.8609] },
    properties: { id: 'govind-bhawan-canteen', name: 'Govind Bhawan Canteen', category: 'food' },
  },
];

function fakeMap(available = true) {
  const calls = { shown: [] as { ids: string[]; query: string }[], resets: 0 };
  const showAllOnMap: ShowAllOnMap = {
    available: () => available,
    show: (found, query) => calls.shown.push({ ids: found.map((p) => p.properties.id), query }),
    reset: () => {
      calls.resets += 1;
    },
  };
  return { calls, showAllOnMap };
}

test('two or more matches get a "Show all" row first, which the arrow keys and Enter choose', () => {
  const { calls, showAllOnMap } = fakeMap();
  const { input, list, status, chosen, cleanup } = createSearchFixture(showAllOnMap, bhawanPlaces);
  try {
    input.value = 'govind';
    input.dispatch('input');
    assert.equal(list.children.length, 3);
    assert.equal(list.children[0]!.id, 'place-result-show-all');
    assert.equal(list.children[0]!.textContent, 'Show all 2 on the map');
    // The count is still the number of places.
    assert.equal(status.textContent, '2 matches');

    input.dispatch('keydown', { key: 'ArrowDown' });
    assert.equal(input.attributes.get('aria-activedescendant'), 'place-result-show-all');
    input.dispatch('keydown', { key: 'Enter' });

    assert.deepEqual(calls.shown, [{ ids: ['govind-bhawan', 'govind-bhawan-canteen'], query: 'govind' }]);
    assert.equal(chosen.length, 0);
    assert.equal(list.hidden, true);
    // The query stays in the box, so it's clear what the map is showing.
    assert.equal(input.value, 'govind');
  } finally {
    cleanup();
  }
});

test('Enter without picking a row still opens the first place', () => {
  const { calls, showAllOnMap } = fakeMap();
  const { input, chosen, cleanup } = createSearchFixture(showAllOnMap, bhawanPlaces);
  try {
    input.value = 'govind bhawan';
    input.dispatch('input');
    input.dispatch('keydown', { key: 'Enter' });
    assert.deepEqual(chosen.map((p) => p.properties.id), ['govind-bhawan']);
    assert.deepEqual(calls.shown, []);
  } finally {
    cleanup();
  }
});

test('one match, or no map to show them on, gets no "Show all" row', () => {
  const withMap = fakeMap();
  let fixture = createSearchFixture(withMap.showAllOnMap, bhawanPlaces);
  try {
    fixture.input.value = 'govind bhawan canteen';
    fixture.input.dispatch('input');
    assert.deepEqual(fixture.list.children.map((c) => c.id), ['place-result-govind-bhawan-canteen']);
  } finally {
    fixture.cleanup();
  }

  const noMap = fakeMap(false);
  fixture = createSearchFixture(noMap.showAllOnMap, bhawanPlaces);
  try {
    fixture.input.value = 'govind';
    fixture.input.dispatch('input');
    assert.equal(fixture.list.children.length, 2);
    assert.equal(fixture.status.textContent, '2 matches');
  } finally {
    fixture.cleanup();
  }
});

test('a new search, choosing a place or Clear puts the map back', () => {
  const { calls, showAllOnMap } = fakeMap();
  const { input, list, clearButton, cleanup } = createSearchFixture(showAllOnMap, bhawanPlaces);
  try {
    input.value = 'govind';
    input.dispatch('input');
    assert.equal(calls.resets, 1);
    list.children[0]!.dispatch('click');
    assert.equal(calls.shown.length, 1);

    // Reopening the same results with the arrow keys keeps them on the map.
    input.dispatch('keydown', { key: 'ArrowDown' });
    assert.equal(calls.resets, 1);

    list.children[2]!.dispatch('click');
    assert.equal(calls.resets, 2);

    input.value = 'gov';
    input.dispatch('input');
    assert.equal(calls.resets, 3);

    clearButton.dispatch('click');
    assert.equal(calls.resets, 4);
  } finally {
    cleanup();
  }
});

test('mapped names use relative positions and stay out of the directory Show all action', async t => {
  const { calls, showAllOnMap } = fakeMap();
  const blocks = [0.002, 0, 0.001].map((offset, i): MappedBuilding => ({
    name: 'Govind Bhawan', osm: `way/${i + 10}`,
    geometry: { type: 'Polygon', coordinates: [
      mapped.geometry.coordinates[0]!.map(([x, y]) => [x, y + offset]),
    ] },
  }));
  const { input, list, status, cleanup } = createSearchFixture(showAllOnMap, bhawanPlaces, {
    load: async () => blocks, choose() {},
  });
  t.after(cleanup);
  input.dispatch('focus');
  input.value = 'govind';
  input.dispatch('input');
  await Promise.resolve();
  assert.equal(status.textContent, '5 matches');
  const group = list.children.at(-1)!;
  assert.deepEqual(group.children.slice(1).map(option => option.children[0]!.textContent),
    ['North building', 'Middle building', 'South building']);
  assert.deepEqual(group.children.slice(1).map(option => option.id),
    ['building-result-way-10', 'building-result-way-12', 'building-result-way-11']);
  input.dispatch('keydown', { key: 'ArrowDown' });
  input.dispatch('keydown', { key: 'Enter' });
  assert.equal(input.value, 'govind');
  assert.deepEqual(calls.shown[0]?.ids, ['govind-bhawan', 'govind-bhawan-canteen']);
});

test('filters search results when an open-time predicate is active and resets when cleared', () => {
  const prevDoc = (globalThis as Record<string, unknown>).document;
  (globalThis as Record<string, unknown>).document = { createElement: () => new FakeElement() };
  try {
  const openPlace: Place = {
    type: 'Feature',
    properties: { id: 'lib', name: 'Central Library', category: 'academic' },
    geometry: { type: 'Point', coordinates: [77.895, 29.865] },
  };
  const closedPlace: Place = {
    type: 'Feature',
    properties: { id: 'admin', name: 'Central Admin Office', category: 'services' },
    geometry: { type: 'Point', coordinates: [77.896, 29.866] },
  };

  let onlyOpen = true;
  const input = Object.assign(new FakeElement(), {
    value: 'Central',
    focus() {},
  }) as unknown as HTMLInputElement;
  const clearButton = new FakeElement() as unknown as HTMLButtonElement;
  const list = new FakeElement() as unknown as HTMLUListElement;
  const status = new FakeElement() as unknown as HTMLParagraphElement;

  const controller = setUpPlaceSearch(
    input,
    clearButton,
    list,
    status,
    [openPlace, closedPlace],
    () => {},
    undefined,
    (p) => p.properties.name,
    undefined,
    (place) => !onlyOpen || place.properties.id === 'lib',
  );

  controller.refresh();
  assert.equal(status.textContent, '1 match');
  assert.equal((list as unknown as FakeElement).children.length, 1);

  onlyOpen = false;
  controller.refresh();
  assert.equal(status.textContent, '2 matches');
  assert.equal((list as unknown as FakeElement).children.length, 2);
  } finally {
    (globalThis as Record<string, unknown>).document = prevDoc;
  }
});

test('late room results leave a matching place first and keep its keyboard selection', async () => {
  const place = structuredClone(samplePlaces[0]!);
  place.properties.aliases = ['Demo 101'];
  const fixture = createSearchFixture(undefined, [place], undefined, {
    load: async () => [{ id: 'b', label: '101', aliases: ['Demo 101'], building: 'sample', name: 'Sample Hall', floorLabel: 'First' }],
    choose: () => assert.fail('expected the selected place'),
  });
  const { input, list } = fixture;
  try {
    input.value = 'Demo 101';
    input.dispatch('input');
    input.dispatch('keydown', { key: 'ArrowDown' });
    const first = list.children[0]!.id;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(list.children.length, 2);
    assert.equal(list.children[0]!.id, first);
    assert.equal(input.attributes.get('aria-activedescendant'), first);
    input.dispatch('keydown', { key: 'Enter' });
    assert.deepEqual(fixture.chosen, [place]);
  } finally {
    fixture.cleanup();
  }
});

const workshop = (id: string, title: string, start: string, end: string): CampusEvent =>
  ({ id, title, place: 'new-lecture-hall-complex', start: `${start}+05:30`, end: `${end}+05:30` });

test('events come below places and open from their row, and Enter still opens the first place', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-23T12:00+05:30') });
  const opened: string[] = [];
  const { input, list, status, chosen, cleanup } = createSearchFixture(undefined, samplePlaces, undefined, undefined, undefined, {
    all: [workshop('talk', 'Lecture on bridges', '2026-12-26T15:00', '2026-12-26T18:00')],
    choose: (event) => opened.push(event.id),
  });
  t.after(cleanup);

  input.value = 'lecture';
  input.dispatch('input');
  assert.equal(status.textContent, '2 matches');
  assert.equal(list.children[0]!.id, 'place-result-new-lecture-hall-complex');
  assert.equal(list.children[1]!.attributes.get('aria-label'), 'Events');
  const row = list.children[1]!.children[1]!;
  assert.equal(row.children[0]!.textContent, 'Sat, 26 Dec, 3:00 pm – 6:00 pm · New Lecture Hall Complex');

  input.dispatch('keydown', { key: 'Enter' });
  assert.equal(chosen.length, 1);
  assert.deepEqual(opened, []);

  input.value = 'bridges';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'Enter' });
  assert.deepEqual(opened, ['talk']);
  assert.equal(input.value, 'Lecture on bridges');
});

test('an event that ends leaves the results, unless its row is highlighted', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-23T12:00+05:30') });
  const { input, list, status, cleanup } = createSearchFixture(undefined, samplePlaces, undefined, undefined, undefined, {
    all: [
      workshop('first', 'Quiz prelims', '2026-12-23T11:00', '2026-12-23T12:10'),
      workshop('second', 'Quiz finals', '2026-12-23T11:00', '2026-12-23T12:20'),
      workshop('third', 'Quiz awards', '2027-02-23T11:00', '2027-02-23T12:20'),
    ],
    choose() {},
  });
  t.after(cleanup);
  const shown = () => list.children[0]!.children.slice(1).map((row) => row.id.replace('event-result-', ''));

  input.value = 'quiz';
  input.dispatch('input');
  assert.deepEqual(shown(), ['first', 'second', 'third']);
  input.dispatch('keydown', { key: 'ArrowDown' });
  input.dispatch('keydown', { key: 'ArrowDown' });
  t.mock.timers.tick(10 * 60_000);
  assert.deepEqual(shown(), ['second', 'third']);
  assert.equal(input.attributes.get('aria-activedescendant'), 'event-result-second');

  t.mock.timers.tick(10 * 60_000);
  assert.deepEqual(shown(), ['second', 'third']);
  assert.equal(input.attributes.get('aria-activedescendant'), 'event-result-second');
  input.dispatch('input');
  assert.deepEqual(shown(), ['third']);
  assert.equal(status.textContent, '1 match');

  input.dispatch('keydown', { key: 'Escape' });
  t.mock.timers.tick(25 * 60 * 60_000);
  assert.equal(list.hidden, true);
});

test('a place says whether it is open, and updates while keeping the highlight', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let status = { state: 'open' as 'open' | 'closed', text: 'Open until 10 pm' };
  const { input, list, cleanup } = createSearchFixture(undefined, samplePlaces, undefined,
    undefined, undefined, undefined, () => status);
  t.after(cleanup);
  const option = () => list.children[0]!;
  const detail = () => option().children[0]!;

  input.value = 'lecture';
  input.dispatch('input');
  assert.equal(detail().children[1]!.textContent, 'Open until 10 pm');
  assert.equal(detail().children[1]!.dataset.state, 'open');
  input.dispatch('keydown', { key: 'ArrowDown' });
  const id = option().id;

  status = { state: 'closed', text: 'Closed · Opens at 8 am' };
  t.mock.timers.tick(15_000);

  assert.equal(detail().children[1]!.textContent, 'Closed · Opens at 8 am');
  assert.equal(input.attributes.get('aria-activedescendant'), id);
  assert.equal(option().attributes.get('aria-selected'), 'true');
});

test('a place with nothing to say yet still updates when it closes', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let status: { state: 'closed'; text: string } | undefined;
  const { input, list, cleanup } = createSearchFixture(undefined, samplePlaces, undefined,
    undefined, undefined, undefined, () => status);
  t.after(cleanup);
  const detail = () => list.children[0]!.children[0]!;

  input.value = 'lecture';
  input.dispatch('input');
  assert.equal(detail().children.length, 0);

  status = { state: 'closed', text: 'Closed now' };
  t.mock.timers.tick(15_000);

  assert.equal(detail().children[1]!.textContent, 'Closed now');
});
