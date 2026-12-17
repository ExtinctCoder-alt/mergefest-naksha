import assert from 'node:assert/strict';
import { test } from 'node:test';
import { featureFilter, type ICanonicalTileID } from '@maplibre/maplibre-gl-style-spec';
import { basemap } from '../src/basemap.ts';
import { backgroundPlaceFilters } from '../src/place-filter.ts';
import type { Place } from '../src/places.ts';

function place(name: string, osm: string, coordinates: [number, number]): Place {
  return {
    type: 'Feature',
    properties: { name, osm, id: osm, category: 'landmark' },
    geometry: { type: 'Point', coordinates },
  };
}

const features = [
  place('Swimming Pool', 'node/3150787598', [77.897393, 29.866348]),
  place('State Bank of India', 'node/2932822246', [77.89595, 29.864516]),
  place('Century Gate', 'node/2932791822', [77.890187, 29.868686]),
  place('Mahatma Gandhi Central Library', 'way/289730185', [77.894801, 29.865321]),
  place('Govind Bhawan', 'relation/6110956', [77.894477, 29.862011]),
  place('James Thomason Building', 'relation/8255183', [77.896574, 29.864672]),
];
const filters = backgroundPlaceFilters(features);
const poi = featureFilter(filters.poi, 'nearby-places.filter').filter;

// MapLibre evaluates distances in tile coordinates (extent 8192).
// These are POI points from Naksha's published z17 tiles.
const sbi = { x: 93897, y: 54133, z: 17 } as ICanonicalTileID;
const library = { x: 93896, y: 54133, z: 17 } as ICanonicalTileID;
const govind = { x: 93896, y: 54135, z: 17 } as ICanonicalTileID;

test('matches OSM type and id even when names differ, and keeps a different SBI node', () => {
  for (let zoom = 14; zoom <= 20; zoom++) {
    const visible = (osm: string, name: string) =>
      poi({ zoom }, { type: 'Point', properties: { osm, name }, geometry: [[{ x: 410, y: 8016 }]] }, sbi);
    assert.equal(visible('node/3150787598', 'IIT Roorkee Swimming Pool'), false);
    assert.equal(visible('node/2932822246', 'State Bank of India'), false);
    assert.equal(visible('node/999', 'State Bank of India'), true);
    assert.equal(visible('way/2932822246', 'State Bank of India'), true);
  }
});

test('a separate POI for a building needs both a matching label and a nearby point', () => {
  const point = { type: 'Point' as const, geometry: [[{ x: 5410, y: 6096 }]] };
  const properties = { osm: 'node/2932759218', name: 'LIBRARY' };
  assert.equal(poi({ zoom: 17 }, { ...point, properties }, library), false);
  assert.equal(poi({ zoom: 17 }, { ...point, properties }, govind), true);

  const geometry = [[{ x: 4194, y: 192 }]];
  const visible = (name: string) => poi({ zoom: 17 }, {
    type: 'Point', geometry, properties: { name, osm: 'node/5417800173' },
  }, govind);
  assert.equal(visible('Govind Bhawan'), false);
  assert.equal(visible('Govind Bhawan Canteen'), true);
  assert.equal(visible('Punjab National Bank'), true);
});

test('both gate symbols are filtered without removing other gates or building outlines', () => {
  const style = basemap(new URL('https://example.org/map/'), false, features);
  for (const id of ['gates', 'gate-names', 'building-names']) {
    const layer = style.layers.find(l => l.id === id);
    assert.ok(layer && 'filter' in layer && layer.filter);
    const show = featureFilter(layer.filter, id).filter;
    const visible = (osm: string) => show({ zoom: 17 }, { type: 'Point', properties: { osm, name: 'Gate' } });
    assert.equal(visible(id === 'building-names' ? 'relation/8255183' : 'node/2932791822'), false);
    assert.equal(visible('node/11333377409'), true);
  }
  const buildings = style.layers.find(l => l.id === 'buildings');
  assert.ok(buildings && !('filter' in buildings));
});

test('picks up a new place without a reference and handles an empty collection', () => {
  const newPlace = {
    type: 'Feature', properties: { name: 'Reading Room', aliases: ['Study Hall'], id: 'room', category: 'academic' },
    geometry: { type: 'Point', coordinates: [77.8948, 29.86532] },
  } satisfies Place;
  const point = { type: 'Point' as const, properties: { name: 'Study Hall' }, geometry: [[{ x: 5410, y: 6096 }]] };
  for (const places of [[], [newPlace]]) {
    const show = featureFilter(backgroundPlaceFilters(places).poi, 'poi').filter;
    assert.equal(show({ zoom: 17 }, point, library), places.length === 0);
  }
});
