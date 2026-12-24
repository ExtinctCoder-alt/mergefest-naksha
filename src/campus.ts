import campusBoundaryData from '../data/campus-boundary.json' with { type: 'json' };

// [longitude, latitude], as GeoJSON and MapLibre expect.
export type LngLat = [number, number];

// IIT Roorkee's main campus outline from OpenStreetMap way 52435788.
// OSM data © OpenStreetMap contributors, ODbL 1.0; retrieval/update notes are in data/README.md.
const boundaryFeature = campusBoundaryData.features[0]!;
export const CAMPUS_BOUNDARY = boundaryFeature.geometry.coordinates[0] as unknown as LngLat[];

// Framing extent around the real outline, with a 200 m margin for gates and
// edge roads. This rectangle is not used to decide whether a point is on campus.
const CAMPUS_MARGIN_METERS = 200;
const CAMPUS_LATITUDES = CAMPUS_BOUNDARY.map(([, lat]) => lat);
const CAMPUS_LONGITUDES = CAMPUS_BOUNDARY.map(([lng]) => lng);
const CAMPUS_MID_LATITUDE = (Math.min(...CAMPUS_LATITUDES) + Math.max(...CAMPUS_LATITUDES)) / 2;
const LATITUDE_MARGIN = CAMPUS_MARGIN_METERS / 111_320;
const LONGITUDE_MARGIN = CAMPUS_MARGIN_METERS / (111_320 * Math.cos(CAMPUS_MID_LATITUDE * Math.PI / 180));

export const CAMPUS_BOUNDS: { west: number; south: number; east: number; north: number } = {
  west: Math.min(...CAMPUS_LONGITUDES) - LONGITUDE_MARGIN,
  south: Math.min(...CAMPUS_LATITUDES) - LATITUDE_MARGIN,
  east: Math.max(...CAMPUS_LONGITUDES) + LONGITUDE_MARGIN,
  north: Math.max(...CAMPUS_LATITUDES) + LATITUDE_MARGIN,
};

export const CAMPUS_CENTER: LngLat = [77.8962, 29.8664];

const b = CAMPUS_BOUNDS;
export const MAP_BOUNDS: [LngLat, LngLat] = [
  [b.west - 0.01, b.south - 0.01],
  [b.east + 0.01, b.north + 0.01],
];

export const TILE_BOUNDS: [number, number, number, number] = [
  MAP_BOUNDS[0][0] - 0.003,
  MAP_BOUNDS[0][1] - 0.003,
  MAP_BOUNDS[1][0] + 0.003,
  MAP_BOUNDS[1][1] + 0.003,
];

export function isInsideCampus([lng, lat]: LngLat): boolean {
  let inside = false;
  for (let i = 0, j = CAMPUS_BOUNDARY.length - 1; i < CAMPUS_BOUNDARY.length; j = i++) {
    const [xi, yi] = CAMPUS_BOUNDARY[i]!;
    const [xj, yj] = CAMPUS_BOUNDARY[j]!;
    const crosses = (yi > lat) !== (yj > lat)
      && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Split at boundary crossings so each piece can be classified by its midpoint. */
export function* campusSegmentParts(a: LngLat, b: LngLat) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (!dx && !dy) return;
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
    yield { start: at(start), end: at(end), midpoint: at((start + end) / 2) };
  }
}

const CAMPUS_EDGE_TOLERANCE_METERS = 15;
const METERS_PER_DEGREE = 111_320;

/** Distance from a point to the nearest segment of the outline, in metres. */
export function distanceToCampusBoundary(point: LngLat): number {
  if (isInsideCampus(point)) return 0;

  const [lng, lat] = point;
  const longitudeScale = METERS_PER_DEGREE * Math.cos(lat * Math.PI / 180);
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 1; i < CAMPUS_BOUNDARY.length; i++) {
    const [startLng, startLat] = CAMPUS_BOUNDARY[i - 1]!;
    const [endLng, endLat] = CAMPUS_BOUNDARY[i]!;
    const startX = (startLng - lng) * longitudeScale;
    const startY = (startLat - lat) * METERS_PER_DEGREE;
    const endX = (endLng - lng) * longitudeScale;
    const endY = (endLat - lat) * METERS_PER_DEGREE;
    const dx = endX - startX;
    const dy = endY - startY;
    const lengthSquared = dx * dx + dy * dy;
    const projection = lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, -(startX * dx + startY * dy) / lengthSquared));
    const nearestX = startX + projection * dx;
    const nearestY = startY + projection * dy;
    nearest = Math.min(nearest, Math.hypot(nearestX, nearestY));
  }
  return nearest;
}

/** Accept campus points and gates within 15 m of the mapped boundary. */
export function isOnCampus(point: LngLat): boolean {
  return isInsideCampus(point) || distanceToCampusBoundary(point) <= CAMPUS_EDGE_TOLERANCE_METERS;
}

/** Distance between two points on campus, in metres. Accurate to well under a metre at this scale. */
export function distanceMeters([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const midLatitude = ((lat1 + lat2) / 2) * Math.PI / 180;
  const dx = (lng2 - lng1) * METERS_PER_DEGREE * Math.cos(midLatitude);  
  const dy = (lat2 - lat1) * METERS_PER_DEGREE;  
  return Math.hypot(dx, dy);    
}
