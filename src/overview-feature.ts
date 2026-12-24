import { polygons, type MappedBuilding } from './buildings.ts';
import type { LngLat } from './campus.ts';
import { overviewView, projectCampusPoint } from './campus-projection.ts';
import type { MapResult } from './map-search.ts';

export function projectFeature(geometry: (MappedBuilding | MapResult)['geometry']) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  function project(point: LngLat) {
    const [x, y] = projectCampusPoint(...point);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    return [x, y];
  }
  const line = (points: LngLat[]) => 'M' + points.map(project).join(' ');
  let paths: string[] = [];
  if (geometry.type === 'Point') project(geometry.coordinates);
  else if (geometry.type === 'MultiLineString') paths = geometry.coordinates.map(line);
  else paths = polygons(geometry).map(part => part.map(ring => line(ring) + 'Z').join(''));
  return {
    paths, x: (left + right) / 2, y: (top + bottom) / 2,
    width: right - left, height: bottom - top,
  };
}

export function featureZoom(feature: ReturnType<typeof projectFeature>, width: number, height: number) {
  const { scale } = overviewView(width, height, 1, feature.x, feature.y);
  for (const zoom of [4, 2]) {
    if (feature.width * scale * zoom <= width - 48 && feature.height * scale * zoom <= height - 48) return zoom;
  }
  return 1;
}
