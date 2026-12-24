import { POI_RADIUS_METRES } from '../src/place-filter.ts';
import { CAMPUS_BOUNDARY, distanceMeters, isInsideCampus, type LngLat } from '../src/campus.ts';
import { polygons, type MappedBuilding } from '../src/buildings.ts';
import { isInRing } from '../src/building-highlight.ts';
import { parseMapSearch, type MapResult } from '../src/map-search.ts';
import type { toTileFeatures } from './map-data.ts';

// Split at every crossing before testing the midpoint. A way can leave and
// re-enter campus even when both endpoints are inside.
export function clipLine(points: LngLat[]): LngLat[][] {
  const lines: LngLat[][] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if (!dx && !dy) continue;
    const cuts = new Set([0, 1]);
    for (let j = 1; j < CAMPUS_BOUNDARY.length; j++) {
      const c = CAMPUS_BOUNDARY[j - 1]!, d = CAMPUS_BOUNDARY[j]!;
      const ex = d[0] - c[0], ey = d[1] - c[1];
      const det = dx * ey - dy * ex;
      if (!det) continue;
      const t = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / det;
      const u = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / det;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.add(t);
    }
    const at = (t: number): LngLat => t === 0 ? a : t === 1 ? b : [a[0] + t * dx, a[1] + t * dy];
    const sorted = [...cuts].sort((x, y) => x - y);
    for (let j = 1; j < sorted.length; j++) {
      const start = sorted[j - 1]!, end = sorted[j]!;
      if (!isInsideCampus(at((start + end) / 2))) continue;
      const last = lines.at(-1);
      if (last && last.at(-1) === at(start)) last.push(at(end));
      else lines.push([at(start), at(end)]);
    }
  }
  return lines;
}

function labelsBuilding(point: LngLat, name: string, building: MappedBuilding): boolean {
  const label = name.toLowerCase();
  const title = building.name.toLowerCase();
  return polygons(building.geometry).some(([outer, ...holes]) => {
    if (!outer || holes.some(hole => isInRing(point, hole))) return false;
    if (label === title) return isInRing(point, outer) || outer.some(p => distanceMeters(point, p) <= POI_RADIUS_METRES);
    // A labelled outline vertex can spell out a longer name, e.g. Mechanical Engineering Department.
    const words = title.split(/\s+/);
    return words.length > 1 && label.startsWith(words[0]! + ' ') && label.endsWith(' ' + words.at(-1))
      && words.every(word => label.split(/\s+/).includes(word))
      && outer.some(p => p[0] === point[0] && p[1] === point[1]);
  });
}

export function mapSearchIndex(features: ReturnType<typeof toTileFeatures>, buildings: MappedBuilding[]) {
  const results: MapResult[] = [];
  for (const { properties, geometry, tippecanoe: { layer } } of features) {
    if (!('kind' in properties)) continue;
    const name = properties.name?.trim();
    const osm = properties.osm;
    if (!name || /^gate$/i.test(name) || !osm) continue;
    if (geometry.type === 'Point' && (layer === 'gate' || layer === 'poi')) {
      const point = geometry.coordinates as LngLat;
      if (!isInsideCampus(point)) continue;
      if (buildings.some(b => labelsBuilding(point, name, b))) continue;
      results.push({ name, osm, kind: layer === 'gate' ? 'Gate' : 'Landmark', geometry: { type: 'Point', coordinates: point } });
    }
    if (geometry.type !== 'LineString' || (layer !== 'road' && layer !== 'path')) continue;
    const coordinates = clipLine(geometry.coordinates as LngLat[]);
    if (!coordinates.length) continue;
    const vertices = new Set(coordinates.flat().map(point => point.join(',')));
    const kind = layer === 'road' ? 'Road' : 'Path';
    const otherWays: string[] = [];
    // A late segment can bridge two previously separate stretches.
    for (const row of [...results]) {
      if (row.kind !== kind || row.name.toLowerCase() !== name.toLowerCase() || row.geometry.type !== 'MultiLineString') continue;
      if (!row.geometry.coordinates.flat().some(point => vertices.has(point.join(',')))) continue;
      coordinates.push(...row.geometry.coordinates);
      otherWays.push(row.osm, ...row.otherWays ?? []);
      results.splice(results.indexOf(row), 1);
    }
    results.push({ name, kind, osm, ...(otherWays.length ? { otherWays } : {}), geometry: { type: 'MultiLineString', coordinates } });
  }
  return parseMapSearch(results);
}
