import { POI_RADIUS_METRES } from '../src/place-filter.ts';
import { campusSegmentParts, distanceMeters, isInsideCampus, type LngLat } from '../src/campus.ts';
import { polygons, type MappedBuilding } from '../src/buildings.ts';
import { isInRing } from '../src/building-highlight.ts';
import { parseMapSearch, type MapResult } from '../src/map-search.ts';
import type { toTileFeatures } from './map-data.ts';

// Split at every crossing before testing the midpoint. A way can leave and
// re-enter campus even when both endpoints are inside.
export function clipLine(points: LngLat[]): LngLat[][] {
  const lines: LngLat[][] = [];
  for (let i = 1; i < points.length; i++) {
    for (const { start, end, midpoint } of campusSegmentParts(points[i - 1]!, points[i]!)) {
      if (!isInsideCampus(midpoint)) continue;
      const last = lines.at(-1);
      if (last && last.at(-1) === start) last.push(end);
      else lines.push([start, end]);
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
