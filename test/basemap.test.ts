import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { Feature, Geometry, LineString, Polygon } from 'geojson';
import { checkMap } from '../scripts/check-map.ts';
import { tilePaths, toTileFeature } from '../scripts/map-data.ts';
import { basemap, campusTileUrls } from '../src/basemap.ts';
import { tileBounds } from '../src/building-highlight.ts';
import { CAMPUS_BOUNDARY, CAMPUS_CENTER, MAP_BOUNDS, TILE_BOUNDS } from '../src/campus.ts';

function feature(geometry: Geometry, tags: Record<string, string>) {
  return toTileFeature({ type: 'Feature', geometry, properties: { '@type': 'way', '@id': 42, ...tags } });
}

test('keeps footpaths, steps, gates and road hierarchy in separate styles', () => {
  const way = { type: 'LineString' as const, coordinates: [[77.89, 29.86], [77.89, 29.87]] };
  for (const highway of ['footway', 'path', 'pedestrian', 'steps']) {
    const path = feature(way, { highway })!;
    assert.equal(path.tippecanoe.layer, 'path');
    assert.equal(path.properties.kind, highway);
  }
  assert.equal(feature(way, { highway: 'primary' })?.properties.kind, 'major');
  assert.equal(feature(way, { highway: 'service' })?.properties.kind, 'service');
  assert.equal(feature(way, { highway: 'construction' }), undefined);
  const gate = feature({ type: 'Point', coordinates: CAMPUS_CENTER }, { '@type': 'node', barrier: 'gate' });
  assert.equal(gate?.tippecanoe.layer, 'gate');
  assert.equal(gate?.properties.osm, 'node/42');
});

test('retains building outlines, names and OSM references without duplicating closed ways', () => {
  const ring = [[77.89, 29.86], [77.89, 29.87], [77.90, 29.87], [77.89, 29.86]];
  const tags = { building: 'yes', name: 'पुस्तकालय', 'name:en': 'Library', '@type': 'relation' };
  const geometry = { type: 'MultiPolygon' as const, coordinates: [[ring]] };
  const result = feature(geometry, tags)!;
  assert.equal(result.tippecanoe.layer, 'building');
  assert.deepEqual(result.geometry, geometry);
  assert.deepEqual(result.properties, { kind: 'building', name: 'Library', osm: 'relation/42' });
  assert.equal(feature({ type: 'LineString', coordinates: ring }, tags), undefined);
  assert.equal(feature(geometry, { building: 'yes', name: 'Library' })?.properties.name, 'Library');
  assert.equal(feature(geometry, { building: 'house', name: 'Home' })?.properties.name, undefined);
  assert.equal(feature(geometry, { amenity: 'hospital' })?.properties.kind, 'hospital');
  assert.equal(feature(geometry, { amenity: 'hospital', building: 'yes' })?.tippecanoe.layer, 'building');
});

test('rejects an incomplete tile grid and a grid that has lost its features', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'naksha-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => checkMap(dir), /ENOENT/);
  for (const path of tilePaths()) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '');
  }
  assert.throws(() => checkMap(dir), /Zoom 14: expected at least .* building/);
});

test('the availability samples are distinct campus tiles in the generated tile grid', () => {
  const root = new URL('https://example.org/mergefest-naksha/map/');
  const paths = new Set(tilePaths());
  const samples = campusTileUrls(root).map((url) => url.href.slice(root.href.length));
  assert.equal(new Set(samples).size, 2);
  assert.ok(samples.every((path) => paths.has(path)));
});

test('both themes use local tiles and glyphs under the configured Pages path', () => {
  for (const dark of [true, false]) {
    const root = new URL('https://example.org/mergefest-naksha/pr-123/map/');
    const style = basemap(root, dark, [{
      type: 'Feature',
      properties: { id: 'library', name: 'Campus Library', category: 'academic', osm: 'way/42' },
      geometry: { type: 'Point', coordinates: CAMPUS_CENTER },
    }]);
    assert.deepEqual(validateStyleMin(style), []);
    assert.equal(style.glyphs, root.href + 'fonts/{fontstack}/{range}.pbf');
    const source = style.sources.openmaptiles!;
    assert.equal(source.type, 'vector');
    assert.deepEqual(source.tiles, [root.href + '{z}/{x}/{y}.pbf']);
    assert.match(source.attribution!, /OpenStreetMap contributors/);
    assert.ok(style.layers.some(l => 'source-layer' in l && l['source-layer'] === 'building'));
    assert.doesNotMatch(JSON.stringify(style), /openfreemap/i);

    const mask = style.sources['campus-mask'];
    assert.equal(mask?.type, 'geojson');
    if (mask?.type !== 'geojson') throw new Error('Campus mask must be GeoJSON');
    const maskFeature = mask.data as Feature<Polygon>;
    assert.equal(maskFeature.geometry.type, 'Polygon');
    assert.equal(maskFeature.geometry.coordinates.length, 2, 'the campus outline must remain a clear hole');
    const outer = maskFeature.geometry.coordinates[0]!;
    assert.ok(Math.min(...outer.map(([lng]) => lng!)) < MAP_BOUNDS[0][0] - 1.9);
    assert.ok(Math.max(...outer.map(([lng]) => lng!)) > MAP_BOUNDS[1][0] + 1.9);
    assert.ok(Math.min(...outer.map(([, lat]) => lat!)) < MAP_BOUNDS[0][1] - 1.9);
    assert.ok(Math.max(...outer.map(([, lat]) => lat!)) > MAP_BOUNDS[1][1] + 1.9);
    const layerIndex = (id: string) => style.layers.findIndex((layer) => layer.id === id);
    assert.ok(layerIndex('buildings') < layerIndex('outside-campus'));
    assert.ok(layerIndex('outside-campus') < layerIndex('campus-outline'));
    assert.ok(layerIndex('campus-outline') < layerIndex('road-names'));
    assert.ok(layerIndex('outside-campus') < layerIndex('path-names'));
    assert.ok(layerIndex('outside-campus') < layerIndex('road-names'));

    const roadNames = style.layers.find((layer) => layer.id === 'road-names');
    assert.ok(roadNames && 'source-layer' in roadNames);
    assert.equal(roadNames['source-layer'], 'road');
    assert.deepEqual(roadNames.filter, ['has', 'name']);
    assert.equal(roadNames.minzoom, 15);

    const outline = style.sources['campus-outline'];
    assert.equal(outline?.type, 'geojson');
    if (outline?.type !== 'geojson') throw new Error('Campus outline must be GeoJSON');
    const outlineFeature = outline.data as Feature<LineString>;
    assert.equal(outlineFeature.geometry.type, 'LineString');
    assert.deepEqual(outlineFeature.geometry.coordinates, CAMPUS_BOUNDARY);
  }
});

test('generated tiles cover all four corners of the pannable area at each zoom', () => {
  const [[west, south], [east, north]] = MAP_BOUNDS;
  assert.ok(TILE_BOUNDS[0] < west && TILE_BOUNDS[1] < south && TILE_BOUNDS[2] > east && TILE_BOUNDS[3] > north);
  const tiles = [...tilePaths()].map(path => {
    const [z, x, y] = path.replace('.pbf', '').split('/').map(Number) as [number, number, number];
    return { z, ...tileBounds({ z, x, y }) };
  });
  for (let z = 14; z <= 17; z++) {
    for (const lng of [west, east]) {
      for (const lat of [south, north]) {
        assert.ok(tiles.some(t => t.z === z && t.west <= lng && t.east >= lng && t.south <= lat && t.north >= lat));
      }
    }
  }
});
