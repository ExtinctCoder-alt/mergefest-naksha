import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  nameToId,
  osmApiUrl,
  parseOsmApiResponse,
  parseOsmRef,
  placeFromOsmResponse,
  polygonCenter,
  type OsmApiResponse,
} from '../scripts/osm-place.ts';
import { validatePlaces } from '../src/places.ts';

function readFixture(name: string): OsmApiResponse {
  const url = new URL(`./fixtures/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as OsmApiResponse;
}

test('parseOsmRef accepts node, way, and relation ids and rejects invalid input', () => {
  assert.deepEqual(parseOsmRef('node/2932791822'), {
    type: 'node',
    id: 2932791822,
    canonical: 'node/2932791822',
  });
  assert.deepEqual(parseOsmRef('way/408149338'), {
    type: 'way',
    id: 408149338,
    canonical: 'way/408149338',
  });
  assert.deepEqual(parseOsmRef('relation/8255183'), {
    type: 'relation',
    id: 8255183,
    canonical: 'relation/8255183',
  });

  assert.throws(() => parseOsmRef('way/0'), /Invalid OpenStreetMap reference/);
  assert.throws(() => parseOsmRef('building/123'), /Invalid OpenStreetMap reference/);
  assert.throws(() => parseOsmRef('https://openstreetmap.org/way/123'), /Invalid OpenStreetMap reference/);
  assert.throws(() => parseOsmRef('way/99999999999999999999'), /exceeds Number\.MAX_SAFE_INTEGER/);
  assert.throws(() => parseOsmRef('way/9007199254740992'), /exceeds Number\.MAX_SAFE_INTEGER/);
  assert.equal(parseOsmRef('way/9007199254740991').id, 9007199254740991);
});

test('parseOsmApiResponse rejects invalid JSON and malformed payloads', () => {
  const ref = parseOsmRef('way/408149338');
  assert.throws(() => parseOsmApiResponse('<html>Bad Gateway</html>', ref), /invalid JSON/);
  assert.throws(() => parseOsmApiResponse('null', ref), /did not contain an "elements" list/);
  assert.throws(() => parseOsmApiResponse('{"version":0.6}', ref), /did not contain an "elements" list/);
  assert.deepEqual(parseOsmApiResponse('{"elements":[]}', ref), { elements: [] });
});

test('osmApiUrl builds the expected OSM v0.6 API URLs', () => {
  assert.equal(
    osmApiUrl(parseOsmRef('node/2932791822')),
    'https://api.openstreetmap.org/api/0.6/node/2932791822.json',
  );
  assert.equal(
    osmApiUrl(parseOsmRef('way/408149338')),
    'https://api.openstreetmap.org/api/0.6/way/408149338/full.json',
  );
  assert.equal(
    osmApiUrl(parseOsmRef('relation/8255183')),
    'https://api.openstreetmap.org/api/0.6/relation/8255183/full.json',
  );
});

test('nameToId turns names into lowercase hyphenated ids', () => {
  assert.equal(nameToId('James Thomason Building'), 'james-thomason-building');
  assert.equal(nameToId('O.P. Jain Auditorium'), 'o-p-jain-auditorium');
  assert.equal(nameToId("Students' Activity Centre"), 'students-activity-centre');
  assert.equal(nameToId('  Café   96  '), 'cafe-96');
  assert.equal(nameToId('---'), '');
});

test('polygonCenter returns the geometric center of a rectangle', () => {
  const rect: [number, number][] = [
    [77.89, 29.86],
    [77.892, 29.86],
    [77.892, 29.864],
    [77.89, 29.864],
    [77.89, 29.86],
  ];
  const [lng, lat] = polygonCenter([rect]);
  assert.ok(Math.abs(lng - 77.891) < 1e-9);
  assert.ok(Math.abs(lat - 29.862) < 1e-9);
});

test('polygonCenter places the point inside an L-shaped building when the centroid falls outside', () => {
  // Thin L-shape in campus coordinates: vertical arm x in [0, 0.001], y in [0, 0.004];
  // horizontal arm x in [0.001, 0.004], y in [0, 0.001].
  // The area-weighted centroid is ~(0.00136, 0.00136), which lies in the empty notch.
  const ox = 77.89;
  const oy = 29.86;
  const lShape: [number, number][] = [
    [ox + 0.0, oy + 0.0],
    [ox + 0.004, oy + 0.0],
    [ox + 0.004, oy + 0.001],
    [ox + 0.001, oy + 0.001],
    [ox + 0.001, oy + 0.004],
    [ox + 0.0, oy + 0.004],
    [ox + 0.0, oy + 0.0],
  ];

  const [lng, lat] = polygonCenter([lShape]);
  const inVerticalArm = lng > ox && lng < ox + 0.001 && lat > oy && lat < oy + 0.004;
  const inHorizontalArm = lng > ox && lng < ox + 0.004 && lat > oy && lat < oy + 0.001;
  assert.ok(inVerticalArm || inHorizontalArm, `Expected point (${lng}, ${lat}) to be inside the L-shape`);
});

test('polygonCenter avoids an inner courtyard hole', () => {
  const ox = 77.89;
  const oy = 29.86;
  const outer: [number, number][] = [
    [ox, oy],
    [ox + 0.004, oy],
    [ox + 0.004, oy + 0.004],
    [ox, oy + 0.004],
    [ox, oy],
  ];
  const courtyard: [number, number][] = [
    [ox + 0.001, oy + 0.001],
    [ox + 0.003, oy + 0.001],
    [ox + 0.003, oy + 0.003],
    [ox + 0.001, oy + 0.003],
    [ox + 0.001, oy + 0.001],
  ];

  const [lng, lat] = polygonCenter([outer], [courtyard]);
  const inOuter = lng > ox && lng < ox + 0.004 && lat > oy && lat < oy + 0.004;
  const inCourtyard = lng > ox + 0.001 && lng < ox + 0.003 && lat > oy + 0.001 && lat < oy + 0.003;
  assert.ok(inOuter && !inCourtyard, `Expected (${lng}, ${lat}) to be in the solid building, not the courtyard`);
});

test('placeFromOsmResponse works offline for a real OSM node', () => {
  const data = readFixture('osm-node.json');
  const place = placeFromOsmResponse(parseOsmRef('node/2932791822'), 'landmark', data);

  assert.equal(place.properties.id, 'century-gate');
  assert.equal(place.properties.name, 'Century Gate');
  assert.equal(place.properties.category, 'landmark');
  assert.equal(place.properties.osm, 'node/2932791822');
  assert.deepEqual(validatePlaces({ type: 'FeatureCollection', features: [place] }), []);
});

test('placeFromOsmResponse works offline for a real OSM way', () => {
  const data = readFixture('osm-way.json');
  const place = placeFromOsmResponse(parseOsmRef('way/408149338'), 'academic', data);

  assert.equal(place.properties.category, 'academic');
  assert.equal(place.properties.osm, 'way/408149338');
  assert.ok(place.properties.name.length > 0);
  assert.match(place.properties.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.deepEqual(validatePlaces({ type: 'FeatureCollection', features: [place] }), []);
});

test('placeFromOsmResponse works offline for a real OSM relation', () => {
  const data = readFixture('osm-relation.json');
  const place = placeFromOsmResponse(parseOsmRef('relation/8255183'), 'academic', data);

  assert.equal(place.properties.id, 'james-thomsan-building');
  assert.equal(place.properties.name, 'James Thomsan Building');
  assert.equal(place.properties.category, 'academic');
  assert.equal(place.properties.osm, 'relation/8255183');
  assert.deepEqual(validatePlaces({ type: 'FeatureCollection', features: [place] }), []);
});

test('placeFromOsmResponse rejects an OSM feature without a name tag', () => {
  const data: OsmApiResponse = {
    elements: [{ type: 'node', id: 123, lat: 29.865, lon: 77.895, tags: { building: 'yes' } }],
  };
  assert.throws(
    () => placeFromOsmResponse(parseOsmRef('node/123'), 'academic', data),
    /has no "name" tag/,
  );
});
