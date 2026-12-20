import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  countByCategory,
  formatPlaces,
  groupPlaces,
  placeImportance,
  rankPlaces,
  validatePlaces,
  type Place,
  type PlaceCollection,
} from '../src/places.ts';
import { distanceMeters } from '../src/campus.ts';

function place(properties: Record<string, unknown>, coordinates: unknown = [77.8948, 29.8653]) {
  return { type: 'Feature', properties, geometry: { type: 'Point', coordinates } };
}

function collection(...features: unknown[]) {
  return { type: 'FeatureCollection', features };
}

const library = { id: 'central-library', name: 'Mahatma Gandhi Central Library', category: 'academic' };

test('keywords can be shared, survive formatting and must be searchable', () => {
  const keywords = ['study space'];
  const data = collection(
    place({ ...library, keywords }),
    place({ id: 'hall', name: 'Hall', category: 'academic', keywords }, [77.896, 29.865]),
  );
  assert.deepEqual(validatePlaces(data), []);
  assert.deepEqual(JSON.parse(formatPlaces(data as PlaceCollection)), data);
  for (const invalid of ['study', [42], [''], [' . '], ['a. b']]) {
    const errors = validatePlaces(collection(place({ ...library, keywords: invalid })));
    assert.match(errors.join(' '), /keywords/);
  }
});

test('the real data file is valid and in the standard layout', () => {
  const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
  const data = JSON.parse(text);
  assert.deepEqual(validatePlaces(data), []);
  assert.equal(formatPlaces(data), text);
});

test('the campus outline is a closed polygon from the documented OSM way', () => {
  const text = readFileSync(new URL('../data/campus-boundary.json', import.meta.url), 'utf8');
  const data = JSON.parse(text);
  assert.equal(data.features[0].properties.osm, 'way/52435788');
  const ring = data.features[0].geometry.coordinates[0];
  assert.ok(ring.length > 4);
  assert.deepEqual(ring[0], ring.at(-1));
});

test('shows the mapped Main Gate as a validated place', () => {
  const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
  const data = JSON.parse(text) as PlaceCollection;
  const mainGate = data.features.find(({ properties }) => properties.id === 'main-gate');
  assert.ok(mainGate);
  assert.equal(mainGate.properties.osm, 'node/2696640220');
  assert.deepEqual(validatePlaces(collection(mainGate)), []);
});

test('accepts a valid place, with or without an OSM reference', () => {
  assert.deepEqual(validatePlaces(collection(place(library))), []);
  assert.deepEqual(validatePlaces(collection(place({ ...library, osm: 'way/289730185' }))), []);
});

test('accepts optional importance (1, 2, or 3) and rejects invalid values', () => {
  assert.deepEqual(validatePlaces(collection(place({ ...library, importance: 1 }))), []);
  assert.deepEqual(validatePlaces(collection(place({ ...library, importance: 3 }))), []);

  const errors = validatePlaces(
    collection(
      place({ ...library, id: 'p-zero', importance: 0 }, [77.8948, 29.8653]),
      place({ ...library, id: 'p-four', importance: 4 }, [77.8948, 29.8663]),
      place({ ...library, id: 'p-str', importance: 'high' }, [77.8948, 29.8673]),
    ),
  );
  assert.equal(errors.length, 3);
  errors.forEach((err) => assert.match(err, /"importance" must be 1 \(major landmark\), 2 \(standard\), or 3 \(minor\)/));
});

test('derives deterministic importance and sort keys from explicit importance or category', () => {
  const sbi = place({ id: 'sbi', name: 'State Bank of India', category: 'services' }) as unknown as Place;
  const boostedSbi = place({
    id: 'sbi',
    name: 'State Bank of India',
    category: 'services',
    importance: 1,
  }) as unknown as Place;
  assert.equal(placeImportance(sbi), 3);
  assert.equal(placeImportance(boostedSbi), 1);

  const ranked = rankPlaces(
    collection(
      place({ id: 'sbi', name: 'State Bank of India', category: 'services' }),
      place({ id: 'rajendra', name: 'Rajendra Bhawan', category: 'bhawan' }),
      place({ id: 'lhc', name: 'New Lecture Hall Complex', category: 'academic' }),
    ) as PlaceCollection,
  );
  const byId = Object.fromEntries(ranked.features.map((f) => [f.properties.id, f.properties]));
  assert.ok(byId.lhc!._sortKey < byId.rajendra!._sortKey);
  assert.ok(byId.rajendra!._sortKey < byId.sbi!._sortKey);
});

test('rejects something that is not a FeatureCollection', () => {
  assert.equal(validatePlaces([]).length, 1);
  assert.equal(validatePlaces({ type: 'Feature' }).length, 1);
});

test('accepts, preserves and validates optional aliases', () => {
  const data = collection(place({ ...library, aliases: ['MGCL', 'Central Lib'] }));
  assert.deepEqual(validatePlaces(data), []);
  assert.deepEqual(JSON.parse(formatPlaces(data as PlaceCollection)), data);

  for (const aliases of ['MGCL', [1], [' '], [' . ']]) {
    assert.match(validatePlaces(collection(place({ ...library, aliases })))[0]!, /alias/);
  }
});

test('rejects aliases shared by different places after normalizing them', () => {
  const data = collection(
    place({ ...library, aliases: ['MGCL'] }),
    place({ ...library, id: 'another-library', aliases: ['M. G. C. L.'] }),
  );
  assert.match(validatePlaces(data)[0]!, /another place already uses the alias/);
});

test('rejects duplicate and badly formed ids', () => {
  const errors = validatePlaces(collection(place(library), place(library), place({ ...library, id: 'Central Library' })));
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /already uses this id/);
  assert.match(errors[1]!, /lowercase words joined by hyphens/);
});

test('rejects a missing name and an unknown category', () => {
  const errors = validatePlaces(collection(place({ id: 'x', name: ' ', category: 'canteen' })));
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /"name" is missing/);
  assert.match(errors[1]!, /"category" must be one of/);
});

test('rejects a malformed OSM reference and unknown properties', () => {
  const errors = validatePlaces(collection(place({ ...library, osm: 'https://osm.org/way/1', floor: 2 })));
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /"osm" must look like/);
  assert.match(errors[1]!, /unknown property "floor"/);
});

test('spots swapped coordinates and places off campus', () => {
  const swapped = validatePlaces(collection(place(library, [29.8653, 77.8948])));
  assert.match(swapped[0]!, /swapped/);
  const delhi = validatePlaces(collection(place(library, [77.209, 28.6139])));
  assert.match(delhi[0]!, /outside the IITR campus/);
  assert.match(delhi[0]!, /about \d+ m outside/);
});

test('uses the campus outline for nearby places and gate tolerance', () => {
  const inside = validatePlaces(collection(place(library, [77.896574, 29.864672])));
  assert.deepEqual(inside, []);

  // The issue's Roorkee Roadways bus stand example sits outside the campus.
  const busStand = validatePlaces(collection(place(library, [77.8890898, 29.864285])));
  assert.match(busStand[0]!, /about 120 m outside the IITR campus/);

  // The main gate is roughly 11 m outside the OSM line; the 15 m allowance
  // keeps it usable. Century Gate is an OSM node on the outline itself.
  const mainGate = validatePlaces(collection(place(library, [77.8893531, 29.865426])));
  assert.deepEqual(mainGate, []);
  const centuryGate = validatePlaces(collection(place(library, [77.8901867, 29.8686858])));
  assert.deepEqual(centuryGate, []);

  // A point just beyond the southeast corner stays within the gate allowance.
  const nearCorner = validatePlaces(collection(place(library, [77.9030635, 29.8597175])));
  assert.deepEqual(nearCorner, []);

  // The inward bend leaves a false-positive pocket inside the old rectangle.
  const inwardBend = validatePlaces(collection(place(library, [77.901, 29.862])));
  assert.match(inwardBend[0]!, /outside the IITR campus/);
});

test('formats one place per line, with rounded coordinates and a fixed key order', () => {
  const data = collection(
    place({ category: 'academic', name: 'Library', id: 'library', importance: 2 }, [77.89480123456, 29.865321]),
  ) as PlaceCollection;
  assert.equal(
    formatPlaces(data),
    '{"type": "FeatureCollection", "features": [\n' +
      '  {"type":"Feature","properties":{"id":"library","name":"Library","category":"academic","importance":2},' +
      '"geometry":{"type":"Point","coordinates":[77.894801,29.865321]}}\n' +
      ']}\n',
    '"geometry":{"type":"Point","coordinates":[77.894801,29.865321]}}\n' +
    ']}\n',
  );
});

test('sorts places by id in natural order without mutating the input list', () => {
  const p1 = place({ id: 'gate-10', name: 'Gate 10', category: 'academic' });
  const p2 = place({ id: 'central-library', name: 'Library', category: 'academic' });
  const p3 = place({ id: 'gate-2', name: 'Gate 2', category: 'academic' });
  const data = collection(p1, p2, p3) as PlaceCollection;

  const output = formatPlaces(data);
  const parsed = JSON.parse(output) as PlaceCollection;

  assert.deepEqual(
    parsed.features.map((f) => f.properties.id),
    ['central-library', 'gate-2', 'gate-10'],
  );
  assert.deepEqual(
    data.features.map((f) => f.properties.id),
    ['gate-10', 'central-library', 'gate-2'],
  );
});

test('groups places in category order, sorted by name, without empty categories', () => {
  const places = [
    place({ id: 'pool', name: 'Pool', category: 'sports' }),
    place({ id: 'block-10', name: 'Block 10', category: 'academic' }),
    place({ id: 'annexe', name: 'annexe', category: 'academic' }),
    place({ id: 'block-2', name: 'Block 2', category: 'academic' }),
  ] as unknown as Place[];
  const groups = groupPlaces(places).map((g) => [g.category, g.places.map((p) => p.properties.name)]);
  assert.deepEqual(groups, [
    ['academic', ['annexe', 'Block 2', 'Block 10']],
    ['sports', ['Pool']],
  ]);
});

test('every place in the real data file is in the list exactly once', () => {
  const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
  const { features } = JSON.parse(text) as PlaceCollection;
  const listed = groupPlaces(features).flatMap((g) => g.places.map((p) => p.properties.id));
  assert.deepEqual(listed.sort(), features.map((p) => p.properties.id).sort());
});

test('reports the place label when importance is invalid', () => {
  const errors = validatePlaces(collection(place({ id: 'sbi', name: 'SBI', category: 'services', importance: 5 })));
  assert.deepEqual(errors, [
    '"sbi": "importance" must be 1 (major landmark), 2 (standard), or 3 (minor).',
  ]);
});

const spot: [number, number] = [77.8948, 29.8653];
const north = (metres: number): [number, number] => [spot[0], spot[1] + metres / 111_320];

test('measures distances in metres, with shorter degrees of longitude on campus', () => {
  assert.ok(Math.abs(distanceMeters(spot, north(100)) - 100) < 0.01);
  const east = distanceMeters(spot, [spot[0] + 0.001, spot[1]]);
  assert.ok(Math.abs(east - 111.32 * Math.cos((spot[1] * Math.PI) / 180)) < 0.01);
});

test('reports two places that use the same OSM feature, however far apart', () => {
  const errors = validatePlaces(collection(
    place({ id: 'pool', name: 'Swimming Pool', category: 'sports', osm: 'way/1' }, spot),
    place({ id: 'iitr-pool', name: 'IITR Pool', category: 'sports', osm: 'way/1' }, north(200)),
  ));
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /"pool" and "iitr-pool" look like the same place: both use osm "way\/1"/);
});

test('reports the same name under 100 m, ignoring capitals, spaces and dots', () => {
  const sbiAt = (metres: number) => validatePlaces(collection(
    place({ id: 'sbi', name: 'SBI', category: 'services' }, spot),
    place({ id: 'sbi-atm', name: 's. b. i.', category: 'services' }, north(metres)),
  ));
  const near = sbiAt(99);
  assert.equal(near.length, 1);
  assert.match(near[0]!, /"sbi" and "sbi-atm" look like the same place: same name, 99 m apart/);
  assert.deepEqual(sbiAt(101), []);
});

test('reports any two places under 5 m apart, whatever their names', () => {
  const pairAt = (metres: number) => validatePlaces(collection(
    place({ id: 'library', name: 'Library', category: 'academic' }, spot),
    place({ id: 'canteen', name: 'Canteen', category: 'student-life' }, north(metres)),
  ));
  const close = pairAt(4.9);
  assert.equal(close.length, 1);
  assert.match(close[0]!, /"library" and "canteen" look like the same place: only 4\.9 m apart/);
  assert.deepEqual(pairAt(5.1), []);
});

test('gives one message for a pair that breaks several rules', () => {
  const errors = validatePlaces(collection(
    place({ id: 'sac', name: 'SAC', category: 'student-life', osm: 'way/7' }, spot),
    place({ id: 'student-activity-centre', name: 'S.A.C.', category: 'student-life', osm: 'way/7' }, north(2)),
  ));
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /"sac" and "student-activity-centre" look like the same place/);
  assert.match(errors[0]!, /both use osm "way\/7"; same name, 2 m apart; only 2\.0 m apart/);
});

test('skips the duplicate checks for a place with broken coordinates', () => {
  const errors = validatePlaces(collection(
    place({ id: 'library', name: 'Library', category: 'academic' }, spot),
    place({ id: 'library-copy', name: 'Library', category: 'academic' }, [null, 'x']),
  ));
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /"coordinates" must be/);
});

test('counts places per category and keeps zero for empty categories', () => {
  const counts = countByCategory([
    { properties: { id: 'library', name: 'Library', category: 'academic' } },
    { properties: { id: 'lhc', name: 'LHC', category: 'academic' } },
    { properties: { id: 'hospital', name: 'Hospital', category: 'health' } },
  ]);
  assert.equal(counts.academic, 2);
  assert.equal(counts.health, 1);
  assert.equal(counts.food, 0);
  assert.equal(counts.bhawan, 0);

  const real = JSON.parse(readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8')) as PlaceCollection;
  const realCounts = countByCategory(real.features);
  const total = Object.values(realCounts).reduce((sum, n) => sum + n, 0);
  assert.equal(total, real.features.length);
});
