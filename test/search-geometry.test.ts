import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSearchGeometry } from '../scripts/check-map.ts';
import { clipLine } from '../scripts/map-search.ts';
import { tileBounds } from '../src/building-highlight.ts';
import type { MappedBuilding } from '../src/buildings.ts';
import type { LngLat } from '../src/campus.ts';
import type { MapResult } from '../src/map-search.ts';

const tile = { z: 17, x: 93897, y: 54133 };
const { west } = tileBounds(tile);
const point = (x: number, y = 29.866): LngLat => [x, y];
const line = (...coordinates: LngLat[][]) => ({ type: 'MultiLineString' as const, coordinates });
const box = (x: number, y: number, d: number): LngLat[] => [
  [x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y],
];
const polygon = (...coordinates: LngLat[][]) => ({ type: 'Polygon' as const, coordinates });

function piece(layer: string, osm: string, geometry: MapResult['geometry'] | MappedBuilding['geometry'], x = tile.x) {
  return { layer, properties: { osm }, geometry, tile: { ...tile, x } };
}

test('swapping Thomson Marg and ECE circle geometry reports both map search references', () => {
  const road = line([point(77.896), point(77.897)]);
  const circle = line(box(77.898, 29.866, 0.0001));
  const data = [piece('road', 'way/1080933922', road), piece('road', 'way/309769624', circle)];
  const rows: MapResult[] = [
    { kind: 'Road', name: 'Thomson Marg', osm: 'way/1080933922', geometry: road },
    { kind: 'Road', name: 'ECE circle', osm: 'way/309769624', geometry: circle },
  ];
  checkSearchGeometry(rows, [], data);
  [rows[0]!.geometry, rows[1]!.geometry] = [circle, road];
  assert.throws(() => checkSearchGeometry(rows, [], data),
    /map-search\.json: Thomson Marg \(way\/1080933922\).*\nmap-search\.json: ECE circle \(way\/309769624\)/);
});

test('swapping Bose Block and IMG lab outlines fails even though both building IDs exist', () => {
  const bose = polygon(box(77.896, 29.866, 0.0002));
  const lab = polygon(box(77.897, 29.866, 0.0002));
  const data = [piece('building', 'way/239708034', bose), piece('building', 'way/395356807', lab)];
  const rows: MappedBuilding[] = [
    { name: 'Bose Block', osm: 'way/239708034', geometry: bose },
    { name: 'IMG lab', osm: 'way/395356807', geometry: lab },
  ];
  checkSearchGeometry([], rows, data);
  [rows[0]!.geometry, rows[1]!.geometry] = [lab, bose];
  assert.throws(() => checkSearchGeometry([], rows, data),
    /buildings\.json: Bose Block \(way\/239708034\).*\nbuildings\.json: IMG lab \(way\/395356807\)/);
});

test('a path can span tiles and ways, with overlapping edges and slightly rounded coordinates', () => {
  const a = point(west - 0.0003), b = point(west + 0.0003), c = point(west + 0.0006);
  const row: MapResult = { kind: 'Path', name: 'Walk', osm: 'way/1', otherWays: ['way/2'], geometry: line([a, c]) };
  const data = [
    piece('path', 'way/1', line([a, point(west + 0.00005, 29.866004)]), tile.x - 1),
    piece('path', 'way/1', line([b, point(west - 0.00005)])),
    piece('path', 'way/2', line([b, c])),
  ];
  checkSearchGeometry([row], [], data);
  assert.throws(() => checkSearchGeometry([row], [], data.slice(1)), /line differs/);
  assert.throws(() => checkSearchGeometry([row], [], data.slice(0, 2)), /missing line for way\/2/);
  assert.throws(() => checkSearchGeometry([{ ...row, geometry: line([a, b]) }], [], data), /line differs/);
});

test('a road crossing the campus boundary is indexed only on the inside', () => {
  const crossing = [point(77.85), point(77.95)];
  const geometry = line(...clipLine(crossing));
  assert.ok(geometry.coordinates.length);
  const row: MapResult = { kind: 'Road', name: 'Crossing', osm: 'way/1', geometry };
  const data = [{ layer: 'road', properties: { osm: row.osm }, tile,
    geometry: { type: 'LineString', coordinates: crossing } }];
  checkSearchGeometry([row], [], data);
});

test('reject an extra shortcut between matching vertices', () => {
  const a = point(77.896), b = point(77.897, 29.8665), c = point(77.898);
  const row: MapResult = { kind: 'Road', name: 'Bend', osm: 'way/1', geometry: line([a, b, c]) };
  const data = [piece('road', row.osm, row.geometry)];
  checkSearchGeometry([row], [], data);
  assert.throws(() => checkSearchGeometry([{ ...row, geometry: line([a, c, b, a]) }], [], data), /line differs/);
});

test('tile cuts are not walls, but a courtyard is part of the indexed outline', () => {
  const outer = box(west - 0.0005, 29.8655, 0.001);
  const hole = box(west + 0.0001, 29.8657, 0.0002);
  const row: MappedBuilding = { name: 'Hall', osm: 'relation/42', geometry: polygon(outer, hole) };
  const data = [piece('building', row.osm, polygon(outer), tile.x - 1), piece('building', row.osm, row.geometry)];
  checkSearchGeometry([], [row], data);
  assert.throws(() => checkSearchGeometry([], [{ ...row, geometry: polygon(outer) }], data), /displaced walls/);
  assert.throws(() => checkSearchGeometry([], [row], []), /Hall \(relation\/42\)/);
});

test('gates and landmarks match by layer and ID, even for namesakes', () => {
  const here = { type: 'Point' as const, coordinates: point(77.896) };
  const there = { type: 'Point' as const, coordinates: point(77.897) };
  const gate: MapResult = { name: 'North', kind: 'Gate', osm: 'node/1', geometry: here };
  const landmark: MapResult = { name: 'North', kind: 'Landmark', osm: 'node/2', geometry: there };
  const data = [piece('gate', gate.osm, here), piece('poi', landmark.osm, there)];
  checkSearchGeometry([gate, landmark], [], data);
  assert.throws(() => checkSearchGeometry([{ ...gate, geometry: there }], [], data), /North \(node\/1\)/);
  assert.throws(() => checkSearchGeometry([gate], [], [piece('poi', gate.osm, here)]), /missing or displaced point/);
});
