import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  groupPieces,
  pickBuilding,
  tileBounds,
  toPieces,
  wallsOf,
  type TileFeature,
  type TileId,
} from '../src/building-highlight.ts';
import type { LngLat } from '../src/campus.ts';

// Shapes are drawn on a grid of 1/1000 of a tile (about 2 m), with y pointing north.
// [0, 0] is the corner where four tiles meet, one per quadrant.
const NE: TileId = { z: 14, x: 11737, y: 6766 };
const NW: TileId = { ...NE, x: NE.x - 1 };
const SE: TileId = { ...NE, y: NE.y + 1 };
const SW: TileId = { ...NW, y: NW.y + 1 };
const { west, south, east, north } = tileBounds(NE);

type XY = [number, number];
const at = ([x, y]: XY): LngLat => [west + ((east - west) * x) / 1000, south + ((north - south) * y) / 1000];
const ring = (...points: XY[]) => [...points, points[0]!].map(at);
const box = (x0: number, y0: number, x1: number, y1: number) => ring([x0, y0], [x1, y0], [x1, y1], [x0, y1]);

function feature(tile: TileId, polygons: LngLat[][][], properties: Record<string, unknown> = { render_height: 5 }): TileFeature {
  return { tile, geometry: { type: 'MultiPolygon', coordinates: polygons }, properties };
}

/** Which of the polygons, all in one feature as in the real tiles, is picked for a point. */
function pick(polygons: LngLat[][][], point: XY): number {
  const buildings = groupPieces(toPieces([feature(NE, polygons)]));
  return buildings.indexOf(pickBuilding(buildings, at(point))!);
}

/** All pieces of the building at a point. */
const buildingAt = (features: TileFeature[], point: XY) =>
  pickBuilding(groupPieces(toPieces(features)), at(point))!;

test('picks the one building under the point out of a feature with many', () => {
  const polygons = [[box(100, 100, 110, 110)], [box(120, 100, 130, 110)], [box(140, 100, 150, 110)]];
  assert.equal(pick(polygons, [125, 105]), 1);
});

test('picks the whole building over an overlapping part of it', () => {
  assert.equal(pick([[box(102, 102, 108, 108)], [box(100, 100, 120, 120)]], [105, 105]), 1);
});

test('picks the building around a courtyard, unless another stands at the point', () => {
  const withCourtyard = [box(100, 100, 130, 130), box(105, 105, 125, 125)];
  assert.equal(pick([withCourtyard], [115, 115]), 0);
  assert.equal(pick([withCourtyard, [box(112, 112, 118, 118)]], [115, 115]), 1);
});

test('picks a U-shaped building that wraps around the point', () => {
  const u = ring([100, 100], [130, 100], [130, 130], [125, 130], [125, 105], [105, 105], [105, 130], [100, 130]);
  assert.equal(pick([[box(140, 100, 150, 110)], [u]], [115, 120]), 1);
});

test('picks nothing for a place that only has a building nearby', () => {
  assert.equal(pick([[box(100, 100, 110, 110)]], [112, 105]), -1);
  assert.equal(pickBuilding([], at([0, 0])), undefined);
});

test('ignores geometry that is not a polygon', () => {
  assert.deepEqual(toPieces([{ tile: NE, geometry: { type: 'Point', coordinates: at([1, 1]) }, properties: null }]), []);
});

test('joins a building cut by a tile edge, with no line along the edge', () => {
  // Each tile also has a strip of 15 beyond its edge, so both repeat the middle of the building.
  const pieces = buildingAt(
    [feature(NW, [[box(-40, 100, 15, 120)]]), feature(NE, [[box(-15, 100, 40, 120)]])],
    [5, 110],
  );
  assert.equal(pieces.length, 2);

  const lines = pieces.flatMap(wallsOf);
  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.equal(line.length, 4);
    // Both lines end on the edge, where the other continues.
    assert.deepEqual([line[0]![0], line[3]![0]], [west, west]);
    assert.ok(line.slice(1, 3).every(([lng]) => lng !== west));
  }
});

test('joins a building that covers the corner of four tiles', () => {
  const whole = [[box(-10, -10, 10, 10)]];
  const pieces = buildingAt([NE, NW, SE, SW].map((tile) => feature(tile, whole)), [5, 5]);
  assert.equal(pieces.length, 4);
  assert.ok(pieces.flatMap(wallsOf).every((line) => line.length === 3));
});

test('drops the copy of a building that only lies in the repeated strip', () => {
  assert.equal(toPieces([feature(NE, [[box(-12, 100, -3, 120)]])]).length, 0);
});

test('keeps buildings apart that only touch, or differ in height, at a tile edge', () => {
  const start = feature(NE, [[box(-15, 100, 40, 120)]]);
  assert.equal(buildingAt([start, feature(NW, [[box(-40, 120, 15, 140)]])], [5, 110]).length, 1);
  assert.equal(
    buildingAt([start, feature(NW, [[box(-40, 100, 15, 120)]], { render_height: 9 })], [5, 110]).length,
    1,
  );
});

test('does not join a building that stands in the gap of a U at a tile edge', () => {
  // The two arms cross the edge, and the gap between them runs from 110 to 130.
  const u = ring([-15, 100], [40, 100], [40, 140], [-15, 140], [-15, 130], [20, 130], [20, 110], [-15, 110]);
  const arms = [[box(-40, 100, 15, 110)], [box(-40, 130, 15, 140)]];
  const inGap = [box(-40, 114, 0, 126)];
  const pieces = buildingAt([feature(NE, [[u]]), feature(NW, [...arms, inGap])], [30, 120]);
  assert.equal(pieces.length, 3);
});

test('keeps the walls of a courtyard', () => {
  const [piece] = toPieces([feature(NE, [[box(100, 100, 130, 130), box(105, 105, 125, 125)]])]);
  assert.deepEqual(wallsOf(piece!), piece!.rings);
});

test('picks a U-shaped building even when a tile edge cuts through the U', () => {
  // Neither half wraps around the point by itself: it's in the gap, in the eastern tile.
  const u = [ring([-30, 100], [30, 100], [30, 105], [-25, 105], [-25, 125], [30, 125], [30, 130], [-30, 130])];
  const pieces = buildingAt([feature(NE, [u]), feature(NW, [u])], [5, 115]);
  assert.equal(pieces.length, 2);
});

// Real outlines from the map's tiles (© OpenStreetMap contributors). MapLibre cuts the tiles
// smaller with every zoom, so a building can be whole at one zoom and in pieces at the next.
const real = JSON.parse(readFileSync(new URL('./buildings.json', import.meta.url), 'utf8')) as Record<string, LngLat[][][]>;

/**
 * The tiles at a zoom that a building lies in, each with a copy of it. Convocation Hall has two
 * outlines: a part of the building, then all of it, which the tiles mark with hide_3d.
 */
function cutAtZoom(polygons: LngLat[][][], z: number): TileFeature[] {
  const points = polygons.flat(2);
  const n = 2 ** z;
  const columns = points.map(([lng]) => Math.floor(((lng + 180) / 360) * n));
  const rows = points.map(([, lat]) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n));
  const range = (values: number[]) => {
    const first = Math.min(...values);
    return Array.from({ length: Math.max(...values) - first + 1 }, (_, i) => first + i);
  };
  return range(columns).flatMap((x) =>
    range(rows).flatMap((y) =>
      polygons.map((polygon, i) => feature({ z, x, y }, [polygon], { render_height: 5, hide_3d: i > 0 })),
    ),
  );
}

const lengthOf = (lines: LngLat[][]) =>
  lines
    .flatMap((line) => line.slice(1).map((b, i) => Math.hypot(b[0] - line[i]![0], b[1] - line[i]![1])))
    .reduce((sum, length) => sum + length, 0);

// Keep the test points with the outline fixtures so edits to the place data cannot change the cases.
const buildingFixtures: Record<string, { point: LngLat; counts: number[] }> = {
  'main-building': { point: [77.896574, 29.864672], counts: [1, 1, 2, 2, 4] },
  'central-library': { point: [77.894801, 29.865321], counts: [1, 1, 1, 1, 1] },
  'lecture-hall-complex': { point: [77.893855, 29.86481], counts: [1, 1, 1, 1, 1] },
  'convocation-hall': { point: [77.890944, 29.86819], counts: [1, 1, 1, 1, 2] },
};

for (const [id, { point, counts }] of Object.entries(buildingFixtures)) {
  test(`outlines all of ${id} at zooms 14 to 18, in ${counts.join(', ')} pieces`, () => {
    const polygons = real[id]!;
    const perimeter = lengthOf(polygons.at(-1)!);

    const buildings = [14, 15, 16, 17, 18].map(
      (z) => pickBuilding(groupPieces(toPieces(cutAtZoom(polygons, z))), point)!,
    );
    assert.deepEqual(buildings.map((building) => building.length), counts);
    // The walls add up to the full outline: none is missing, and no cut is drawn as a wall.
    for (const building of buildings) {
      const length = lengthOf(building.flatMap(wallsOf));
      assert.ok(Math.abs(length / perimeter - 1) < 1e-6, `${length} is not ${perimeter}`);
    }
  });
}
