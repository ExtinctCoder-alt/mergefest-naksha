import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LngLat } from '../src/campus.ts';
import { overviewView, projectCampusPoint } from '../src/campus-projection.ts';
import { featureZoom, projectFeature } from '../src/overview-feature.ts';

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
