import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LngLat } from '../src/campus.ts';
import { overviewView, projectCampusPoint } from '../src/campus-projection.ts';
import { featureZoom, pointsFrame, projectFeature } from '../src/overview-feature.ts';

test('overview points use the same projection as dots and leave a zoom step for the user', () => {
  const coordinates: LngLat = [77.896, 29.866];
  const point = projectFeature({ type: 'Point', coordinates });
  assert.deepEqual([point.x, point.y], projectCampusPoint(...coordinates));
  assert.equal(featureZoom(point, 390, 310), 4);
});

test('all disconnected road sections fit without drawing across the gaps', () => {
  const a: LngLat = [77.890, 29.866];
  const b: LngLat = [77.901, 29.865];
  const route = projectFeature({ type: 'MultiLineString', coordinates: [
    [a, [77.891, 29.866]], [[77.900, 29.865], b],
  ] });
  assert.equal(route.paths.length, 2);
  assert.ok(route.paths[0]!.startsWith('M' + projectCampusPoint(...a)));
  assert.ok(route.paths[1]!.endsWith(String(projectCampusPoint(...b))));
  for (const [width, height] of [[390, 310], [545, 346]] as const) {
    const zoom = featureZoom(route, width, height);
    const view = overviewView(width, height, zoom, route.x, route.y);
    for (const p of [a, b]) {
      const [x, y] = projectCampusPoint(...p);
      assert.ok(Math.abs(x - view.x) < view.w / 2);
      assert.ok(Math.abs(y - view.y) < view.h / 2);
    }
  }
});

test('each building part keeps its courtyard rings in the same closed path', () => {
  const outer: LngLat[] = [[77.895, 29.865], [77.897, 29.865], [77.896, 29.867], [77.895, 29.865]];
  const hole: LngLat[] = [[77.8958, 29.8655], [77.8962, 29.8655], [77.896, 29.866], [77.8958, 29.8655]];
  const single = projectFeature({ type: 'Polygon', coordinates: [outer, hole] });
  const multi = projectFeature({ type: 'MultiPolygon', coordinates: [
    [outer, hole], [outer.map(([x, y]) => [x + 0.003, y])],
  ] });
  assert.match(single.paths[0]!, /^M[^Z]+ZM[^Z]+Z$/);
  assert.equal(single.paths[0], multi.paths[0]);
  assert.equal(multi.paths.length, 2);
  assert.ok(multi.width > single.width);
});

test('pointsFrame computes bounds for empty, single, and multiple points and fits inside overviewView', () => {
  assert.equal(pointsFrame([]), undefined);

  const single = pointsFrame([{ x: 400, y: 500 }]);
  assert.deepEqual(single, { x: 400, y: 500, width: 0, height: 0 });
  assert.equal(featureZoom(single, 390, 310), 4);

  const pts = [
    projectCampusPoint(77.894801, 29.865321),
    projectCampusPoint(77.896574, 29.864672),
    projectCampusPoint(77.89595, 29.864516),
  ].map(([x, y]) => ({ x, y }));
  const frame = pointsFrame(pts)!;
  assert.equal(frame.width, Math.max(...pts.map(p => p.x)) - Math.min(...pts.map(p => p.x)));
  assert.equal(frame.height, Math.max(...pts.map(p => p.y)) - Math.min(...pts.map(p => p.y)));
  for (const [width, height] of [[390, 310], [800, 600]] as const) {
    const zoom = featureZoom(frame, width, height);
    const view = overviewView(width, height, zoom, frame.x, frame.y);
    for (const p of pts) {
      assert.ok(Math.abs(p.x - view.x) < view.w / 2);
      assert.ok(Math.abs(p.y - view.y) < view.h / 2);
    }
  }
});
