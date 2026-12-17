import type { LngLat } from '../src/campus.ts';
import type { Category } from '../src/categories.ts';
import type { Place } from '../src/places.ts';

export type OsmType = 'node' | 'way' | 'relation';

export interface OsmRef {
  type: OsmType;
  id: number;
  canonical: `${OsmType}/${number}`;
}

export interface OsmNodeElement {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

export interface OsmWayElement {
  type: 'way';
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
}

export interface OsmRelationMember {
  type: OsmType;
  ref: number;
  role: string;
}

export interface OsmRelationElement {
  type: 'relation';
  id: number;
  members?: OsmRelationMember[];
  tags?: Record<string, string>;
}

export type OsmElement = OsmNodeElement | OsmWayElement | OsmRelationElement;

export interface OsmApiResponse {
  elements?: OsmElement[];
}

type Ring = LngLat[];

const OSM_REF_PATTERN = /^(node|way|relation)\/([1-9][0-9]*)$/;
const POLE_PRECISION = 1e-7; // ~1 cm in degrees

/** Parses "node/123", "way/408149338", or "relation/8255183". */
export function parseOsmRef(raw: string): OsmRef {
  const trimmed = raw.trim();
  const match = OSM_REF_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(
      `Invalid OpenStreetMap reference "${raw}". Expected "node/<id>", "way/<id>", or "relation/<id>" (for example, way/408149338).`,
    );
  }
  const type = match[1] as OsmType;
  const id = Number(match[2]);
  if (!Number.isSafeInteger(id)) {
    throw new Error(
      `OpenStreetMap id "${match[2]}" in "${raw}" is too large (exceeds Number.MAX_SAFE_INTEGER).`,
    );
  }
  return { type, id, canonical: `${type}/${id}` };
}

/** Parses and validates the raw JSON text returned by the OpenStreetMap v0.6 API. */
export function parseOsmApiResponse(text: string, ref: OsmRef): OsmApiResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `OpenStreetMap API returned invalid JSON for ${ref.canonical}: ${(error as Error).message}`,
    );
  }
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as OsmApiResponse).elements)) {
    throw new Error(`OpenStreetMap API response for ${ref.canonical} did not contain an "elements" list.`);
  }
  return parsed as OsmApiResponse;
}

/** Returns the OpenStreetMap v0.6 API JSON URL for fetching a feature and its geometry. */
export function osmApiUrl(ref: OsmRef): string {
  if (ref.type === 'node') {
    return `https://api.openstreetmap.org/api/0.6/node/${ref.id}.json`;
  }
  return `https://api.openstreetmap.org/api/0.6/${ref.type}/${ref.id}/full.json`;
}

/** Converts a place name into a lowercase hyphenated id matching src/places.ts rules. */
export function nameToId(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Extracts a Place from an OpenStreetMap API response.
 * Throws a descriptive error if the feature, its name, or its geometry is missing/unusable.
 */
export function placeFromOsmResponse(
  ref: OsmRef,
  category: Category,
  data: OsmApiResponse,
): Place {
  const elements = data.elements ?? [];
  const target = elements.find((el) => el.type === ref.type && el.id === ref.id);
  if (!target) {
    throw new Error(`OpenStreetMap response did not contain ${ref.canonical}.`);
  }

  const name = target.tags?.name?.trim();
  if (!name) {
    throw new Error(`${ref.canonical} has no "name" tag on OpenStreetMap.`);
  }

  const id = nameToId(name);
  if (!id) {
    throw new Error(`Could not derive a valid id from name "${name}".`);
  }

  const coordinates = computeOsmCenter(ref, target, elements);

  return {
    type: 'Feature',
    properties: {
      id,
      name,
      category,
      osm: ref.canonical,
    },
    geometry: {
      type: 'Point',
      coordinates,
    },
  };
}

/** Computes [longitude, latitude] for an OSM node, way, or relation. */
export function computeOsmCenter(
  ref: OsmRef,
  target: OsmElement,
  elements: OsmElement[],
): LngLat {
  if (target.type === 'node') {
    return [roundCoord(target.lon), roundCoord(target.lat)];
  }

  const nodeMap = new Map<number, LngLat>();
  const wayMap = new Map<number, number[]>();
  for (const el of elements) {
    if (el.type === 'node') nodeMap.set(el.id, [el.lon, el.lat]);
    else if (el.type === 'way') wayMap.set(el.id, el.nodes);
  }

  if (target.type === 'way') {
    const coords = resolveWayCoords(target.nodes, nodeMap, ref.canonical);
    const point = wayCenter(target.nodes, coords);
    return [roundCoord(point[0]), roundCoord(point[1])];
  }

  // Relation: prefer multipolygon outer/inner rings; fall back to unclosed ways or node members.
  const members = target.members ?? [];
  const outerWays: number[][] = [];
  const innerWays: number[][] = [];
  const fallbackWays: number[][] = [];
  const nodePoints: LngLat[] = [];

  for (const member of members) {
    if (member.type === 'way') {
      const nodes = wayMap.get(member.ref);
      if (!nodes || nodes.length === 0) continue;
      if (member.role === 'outer') outerWays.push(nodes);
      else if (member.role === 'inner') innerWays.push(nodes);
      else fallbackWays.push(nodes);
    } else if (member.type === 'node') {
      const pt = nodeMap.get(member.ref);
      if (pt) nodePoints.push(pt);
    }
  }

  const outerSource = outerWays.length > 0 ? outerWays : fallbackWays;
  const { closed: outerRings, open: openWays } = stitchWays(outerSource, nodeMap);
  const { closed: innerRings } = stitchWays(innerWays, nodeMap);

  if (outerRings.length > 0) {
    const point = polygonCenter(outerRings, innerRings);
    return [roundCoord(point[0]), roundCoord(point[1])];
  }

  if (openWays.length > 0) {
    const longest = openWays.reduce((a, b) => (polylineLength(a) >= polylineLength(b) ? a : b));
    const point = polylineMidpoint(longest);
    return [roundCoord(point[0]), roundCoord(point[1])];
  }

  if (nodePoints.length > 0) {
    const point = averagePoints(nodePoints);
    return [roundCoord(point[0]), roundCoord(point[1])];
  }

  throw new Error(`${ref.canonical} has no usable geometry.`);
}

function resolveWayCoords(
  nodeIds: number[],
  nodeMap: Map<number, LngLat>,
  label: string,
): LngLat[] {
  if (nodeIds.length === 0) {
    throw new Error(`${label} has no nodes.`);
  }
  return nodeIds.map((id) => {
    const pt = nodeMap.get(id);
    if (!pt) throw new Error(`${label} references missing node/${id}.`);
    return pt;
  });
}

function wayCenter(nodeIds: number[], coords: LngLat[]): LngLat {
  if (coords.length === 1) return coords[0]!;
  const isClosed = nodeIds.length >= 4 && nodeIds[0] === nodeIds.at(-1);
  if (isClosed) {
    return polygonCenter([coords], []);
  }
  return polylineMidpoint(coords);
}

/**
 * Stitches OSM way node-id lists into closed rings (when endpoints match) and remaining open polylines.
 * OSM multipolygon relations often split a building's outer boundary across multiple ways.
 */
function stitchWays(
  wayNodeLists: number[][],
  nodeMap: Map<number, LngLat>,
): { closed: Ring[]; open: LngLat[][] } {
  const remaining = wayNodeLists.filter((w) => w.length > 0).map((w) => [...w]);
  const closedIds: number[][] = [];
  const openIds: number[][] = [];

  while (remaining.length > 0) {
    const current = remaining.shift()!;
    let extended = true;
    while (extended && current[0] !== current.at(-1)) {
      extended = false;
      const start = current[0]!;
      const end = current.at(-1)!;
      for (let i = 0; i < remaining.length; i++) {
        const next = remaining[i]!;
        const nextStart = next[0]!;
        const nextEnd = next.at(-1)!;
        if (end === nextStart) {
          current.push(...next.slice(1));
        } else if (end === nextEnd) {
          current.push(...next.slice(0, -1).reverse());
        } else if (start === nextEnd) {
          current.unshift(...next.slice(0, -1));
        } else if (start === nextStart) {
          current.unshift(...next.slice(1).reverse());
        } else {
          continue;
        }
        remaining.splice(i, 1);
        extended = true;
        break;
      }
    }

    if (current.length >= 4 && current[0] === current.at(-1)) {
      closedIds.push(current);
    } else {
      openIds.push(current);
    }
  }

  const toCoords = (ids: number[]) =>
    ids.map((id) => nodeMap.get(id)).filter((pt): pt is LngLat => pt !== undefined);

  return {
    closed: closedIds.map(toCoords).filter((r) => r.length >= 4),
    open: openIds.map(toCoords).filter((p) => p.length > 0),
  };
}

/**
 * Computes a representative centre point for a polygon (outer rings with optional inner hole rings).
 *
 * 1. Computes the area-weighted centroid (shoelace formula), subtracting holes.
 * 2. If that centroid lies inside the solid polygon (inside an outer ring and outside all holes),
 *    returns it directly — exact for rectangles, circles, and most buildings.
 * 3. If the centroid falls outside the solid footprint (e.g., in the empty notch of an L-shaped
 *    building or in an inner courtyard), falls back to the pole of inaccessibility: the interior
 *    point farthest from any boundary.
 */
export function polygonCenter(outerRings: Ring[], innerRings: Ring[] = []): LngLat {
  let totalArea = 0;
  let weightedX = 0;
  let weightedY = 0;

  for (const ring of outerRings) {
    const { area, cx, cy } = ringCentroid(ring);
    totalArea += area;
    weightedX += cx * area;
    weightedY += cy * area;
  }

  for (const ring of innerRings) {
    const { area, cx, cy } = ringCentroid(ring);
    totalArea -= area;
    weightedX -= cx * area;
    weightedY -= cy * area;
  }

  if (totalArea > 0) {
    const centroid: LngLat = [weightedX / totalArea, weightedY / totalArea];
    if (isInsidePolygon(centroid, outerRings, innerRings)) {
      return centroid;
    }
  }

  // Centroid fell outside (e.g., L-shaped or courtyard building): pick the deepest interior point.
  const primaryOuter = outerRings.reduce((a, b) =>
    ringCentroid(a).area >= ringCentroid(b).area ? a : b,
  );
  const containedHoles = innerRings.filter((hole) =>
    hole[0] ? isInRing(hole[0], primaryOuter) : false,
  );
  return poleOfInaccessibility([primaryOuter, ...containedHoles]);
}

function ringCentroid(ring: Ring): { area: number; cx: number; cy: number } {
  // Shift coordinates relative to the first vertex to avoid floating-point cancellation.
  const [x0, y0] = ring[0]!;
  let twiceArea = 0;
  let sumX = 0;
  let sumY = 0;

  for (let i = 0; i < ring.length - 1; i++) {
    const ax = ring[i]![0] - x0;
    const ay = ring[i]![1] - y0;
    const bx = ring[i + 1]![0] - x0;
    const by = ring[i + 1]![1] - y0;
    const cross = ax * by - bx * ay;
    twiceArea += cross;
    sumX += (ax + bx) * cross;
    sumY += (ay + by) * cross;
  }

  if (twiceArea === 0) {
    const avg = averagePoints(ring);
    return { area: 0, cx: avg[0], cy: avg[1] };
  }

  const area = Math.abs(twiceArea) / 2;
  const cx = x0 + sumX / (3 * twiceArea);
  const cy = y0 + sumY / (3 * twiceArea);
  return { area, cx, cy };
}

function isInsidePolygon(point: LngLat, outerRings: Ring[], innerRings: Ring[]): boolean {
  const inOuter = outerRings.some((ring) => isInRing(point, ring));
  if (!inOuter) return false;
  return !innerRings.some((ring) => isInRing(point, ring));
}

function isInRing([lng, lat]: LngLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = ring[i]!;
    const [bx, by] = ring[i + 1]!;
    if (ay > lat !== by > lat && lng < ax + ((lat - ay) / (by - ay)) * (bx - ax)) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Finds the pole of inaccessibility (the point inside the polygon farthest from any edge)
 * using recursive quadtree cell subdivision (the polylabel algorithm).
 */
function poleOfInaccessibility(rings: Ring[]): LngLat {
  const outer = rings[0]!;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [x, y] of outer) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const cellSize = Math.min(width, height);
  if (cellSize === 0) return outer[0]!;

  interface Cell {
    x: number;
    y: number;
    h: number;
    d: number;
    max: number;
  }

  const makeCell = (x: number, y: number, h: number): Cell => {
    const d = pointToPolygonDist(x, y, rings);
    return { x, y, h, d, max: d + h * Math.SQRT2 };
  };

  let bestCell = makeCell(minX + width / 2, minY + height / 2, 0);
  const { cx, cy } = ringCentroid(outer);
  const centroidCell = makeCell(cx, cy, 0);
  if (centroidCell.d > bestCell.d) bestCell = centroidCell;

  const h = cellSize / 2;
  const queue: Cell[] = [];
  for (let x = minX; x < maxX; x += cellSize) {
    for (let y = minY; y < maxY; y += cellSize) {
      queue.push(makeCell(x + h, y + h, h));
    }
  }

  while (queue.length > 0) {
    // Pick the cell with the highest upper bound on distance.
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i]!.max > queue[bestIdx]!.max) bestIdx = i;
    }
    const cell = queue.splice(bestIdx, 1)[0]!;

    if (cell.d > bestCell.d) bestCell = cell;
    if (cell.max - bestCell.d <= POLE_PRECISION) continue;

    const half = cell.h / 2;
    queue.push(
      makeCell(cell.x - half, cell.y - half, half),
      makeCell(cell.x + half, cell.y - half, half),
      makeCell(cell.x - half, cell.y + half, half),
      makeCell(cell.x + half, cell.y + half, half),
    );
  }

  return [bestCell.x, bestCell.y];
}

function pointToPolygonDist(x: number, y: number, rings: Ring[]): number {
  let inside = false;
  let minDistSq = Infinity;

  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const [ax, ay] = ring[i]!;
      const [bx, by] = ring[i + 1]!;
      if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) {
        inside = !inside;
      }
      const distSq = pointToSegmentDistSq(x, y, ax, ay, bx, by);
      if (distSq < minDistSq) minDistSq = distSq;
    }
  }

  return (inside ? 1 : -1) * Math.sqrt(minDistSq);
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx !== 0 || dy !== 0) {
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    ax += dx * t;
    ay += dy * t;
  }
  const ex = px - ax;
  const ey = py - ay;
  return ex * ex + ey * ey;
}

function polylineLength(points: LngLat[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[i + 1]!;
    total += Math.hypot(bx - ax, by - ay);
  }
  return total;
}

function polylineMidpoint(points: LngLat[]): LngLat {
  const total = polylineLength(points);
  if (total === 0) return points[0]!;
  let remaining = total / 2;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen >= remaining && segLen > 0) {
      const t = remaining / segLen;
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    }
    remaining -= segLen;
  }
  return points.at(-1)!;
}

function averagePoints(points: LngLat[]): LngLat {
  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of points) {
    sumX += x;
    sumY += y;
  }
  return [sumX / points.length, sumY / points.length];
}

function roundCoord(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
