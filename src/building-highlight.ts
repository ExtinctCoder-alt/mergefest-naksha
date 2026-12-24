// Outlines the building of the selected place, or all of them if the place lists its buildings.
//
// The background map comes in square tiles, and a building on the edge between tiles is cut up.
// So this file works in four steps:
//   1. toPieces        tile data   -> pieces, each cut off exactly at the edge of its tile
//   2. groupPieces     pieces      -> whole buildings, joined where their cuts meet
//   3. pickBuilding    buildings   -> the one that a place's point belongs to
//   4. draw            a building  -> a fill, and lines along its walls but not along its cuts
// A place that lists its buildings skips steps 2 and 3: listedBuildings finds their pieces by OSM id.

import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { Geometry } from 'geojson';
import { polygons, type MappedBuilding } from './buildings.ts';
import type { LngLat } from './campus.ts';
import { entrancesFor, type Entrance } from './entrances.ts';

// Where the background map keeps its buildings.
const SOURCE = 'openmaptiles';
const SOURCE_LAYER = 'building';

const HIGHLIGHT = 'building-highlight';
const HIGHLIGHT_FILL = `${HIGHLIGHT}-fill`;
const HIGHLIGHT_OUTLINE = `${HIGHLIGHT}-outline`;
const NAVY = '#1b435e';
// For dark mode, where navy can't be seen on the map.
const LIGHT_BLUE = '#5ba4cf';

// In degrees, about 0.1 mm. Two numbers closer than this are the same, apart from rounding.
const EPSILON = 1e-9;
// In degrees, about 1 m. Tiles round positions to about 0.5 m, so a smaller overlap means nothing.
const MIN_OVERLAP = 1e-5;

/** A closed line around an area: the last point repeats the first. */
type Ring = LngLat[];
type Segment = [LngLat, LngLat];

export interface TileId {
  z: number;
  x: number;
  y: number;
}

interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** What querySourceFeatures returns, as far as this file needs it. */
export interface TileFeature {
  tile: TileId;
  geometry: { type: string; coordinates?: unknown };
  properties: Record<string, unknown> | null;
}

/** A stretch where the edge of a tile cuts through a building. */
interface Cut {
  side: keyof Bounds;
  from: number;
  to: number;
}

/** A building, or the part of it that lies in one tile. */
export interface Piece {
  bounds: Bounds;
  osm?: string;
  /** The outer ring, then one for each courtyard. */
  rings: Ring[];
  /** The OSM reference and other properties shared by pieces of the same building. */
  attributes: string;
  cuts: Cut[];
}

/** All known pieces of one building. */
export type Building = Piece[];

// For each side of a tile: which coordinate is fixed along it (0 is longitude, 1 is latitude),
// whether the tile lies towards larger (1) or smaller (-1) values, and the side it touches next door.
const SIDES = [
  { side: 'west', axis: 0, inward: 1, opposite: 'east' },
  { side: 'east', axis: 0, inward: -1, opposite: 'west' },
  { side: 'south', axis: 1, inward: 1, opposite: 'north' },
  { side: 'north', axis: 1, inward: -1, opposite: 'south' },
] as const;

// ---------------------------------------------------------------------------------------------
// 1. Tile data to pieces
// ---------------------------------------------------------------------------------------------

/** The area a tile covers (the usual web map formula). */
export function tileBounds({ z, x, y }: TileId): Bounds {
  const n = 2 ** z;
  const lng = (column: number) => (column / n) * 360 - 180;
  const lat = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) * 180) / Math.PI;
  return { west: lng(x), east: lng(x + 1), north: lat(y), south: lat(y + 1) };
}

/** Splits multipart building features into individual polygons. */
export function toPieces(features: TileFeature[]): Piece[] {
  return features.flatMap(({ tile, geometry, properties }) => {
    const bounds = tileBounds(tile);
    const attributes = JSON.stringify(properties);
    const osm = typeof properties?.osm === 'string' ? properties.osm : undefined;
    return polygonsOf(geometry).flatMap((polygon) => {
      const rings = polygon.map((ring) => clipRing(ring, bounds)).filter((ring) => ring.length > 0);
      // Tiles repeat a strip of their neighbours. What lies only in that strip is left to them.
      if (!rings[0] || ringArea(rings[0]) === 0) return [];
      return [{ bounds, rings, osm, attributes, cuts: findCuts(rings, bounds) }];
    });
  });
}

/** The polygons in a geometry, whether it holds one, many or none. */
function polygonsOf({ type, coordinates }: TileFeature['geometry']): Ring[][] {
  if (type === 'Polygon') return [coordinates as Ring[]];
  if (type === 'MultiPolygon') return coordinates as Ring[][];
  return [];
}

/** Cuts off the parts of a ring outside the bounds, one side after the other. */
function clipRing(ring: Ring, bounds: Bounds): Ring {
  return SIDES.reduce((rest, { side, axis, inward }) => clipSide(rest, axis, bounds[side], inward), ring);
}

/** Cuts off the parts of a ring beyond one straight line (the Sutherland–Hodgman algorithm). */
function clipSide(ring: Ring, axis: 0 | 1, limit: number, inward: 1 | -1): Ring {
  const isInside = (p: LngLat) => (p[axis] - limit) * inward >= 0;
  if (ring.every(isInside)) return ring;

  const kept: Ring = [];
  for (const [a, b] of segmentsOf(ring)) {
    if (isInside(a) !== isInside(b)) kept.push(crossing(a, b, axis, limit));
    if (isInside(b)) kept.push(b);
  }
  return kept[0] ? [...kept, kept[0]] : [];
}

/** The point where the line from a to b crosses the limit. */
function crossing(a: LngLat, b: LngLat, axis: 0 | 1, limit: number): LngLat {
  const t = (limit - a[axis]) / (b[axis] - a[axis]);
  const point: LngLat = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  point[axis] = limit; // Exactly, so that isOnSide() recognises it.
  return point;
}

/** Whether a segment runs along one side of a tile, so it's a cut and not a wall. */
function isOnSide(segment: Segment, bounds: Bounds, { side, axis }: (typeof SIDES)[number]): boolean {
  return segment.every((p) => Math.abs(p[axis] - bounds[side]) < EPSILON);
}

/** Finds where the edges of the tile cut through a building. */
function findCuts(rings: Ring[], bounds: Bounds): Cut[] {
  const segments = rings.flatMap(segmentsOf);
  return SIDES.flatMap((s) => {
    const along = s.axis === 0 ? 1 : 0;
    const lines = segments
      .filter((segment) => isOnSide(segment, bounds, s))
      .map(([a, b]) => ({ from: Math.min(a[along], b[along]), to: Math.max(a[along], b[along]) }));
    return oddlyCovered(lines).map((stretch) => ({ side: s.side, ...stretch }));
  });
}

/**
 * The stretches that an odd number of lines cover.
 * Clipping a U shape through its arms also draws a line across the gap between them, there and
 * back. Those two cancel out here, which leaves only the arms.
 */
function oddlyCovered(lines: { from: number; to: number }[]): { from: number; to: number }[] {
  const stops = [...new Set(lines.flatMap(({ from, to }) => [from, to]))].sort((a, b) => a - b);
  return stops
    .slice(1)
    .map((to, i) => ({ from: stops[i]!, to }))
    .filter((gap) => lines.filter(({ from, to }) => from <= gap.from && to >= gap.to).length % 2 === 1);
}

// ---------------------------------------------------------------------------------------------
// 2. Pieces to buildings
// ---------------------------------------------------------------------------------------------

/** Joins pieces where the same building crosses a tile edge. */
export function groupPieces(pieces: Piece[]): Building[] {
  const waiting = new Set(pieces.filter(({ cuts }) => cuts.length > 0));
  const buildings = pieces.filter(({ cuts }) => cuts.length === 0).map((piece) => [piece]);

  for (const first of waiting) {
    waiting.delete(first);
    const building = [first];
    // The loop also visits the pieces it adds, and so follows the building from tile to tile.
    for (const piece of building) {
      for (const other of waiting) {
        if (!isContinuedBy(piece, other)) continue;
        waiting.delete(other);
        building.push(other);
      }
    }
    buildings.push(building);
  }
  return buildings;
}

/** Whether two pieces look alike and are cut at the same place, from either side of a tile edge. */
function isContinuedBy(a: Piece, b: Piece): boolean {
  return a.attributes === b.attributes && a.cuts.some((cutA) => b.cuts.some((cutB) => meet(a, cutA, b, cutB)));
}

/** Whether two cuts lie on the same tile edge, facing each other, and overlap. */
function meet(a: Piece, cutA: Cut, b: Piece, cutB: Cut): boolean {
  const { opposite } = SIDES.find(({ side }) => side === cutA.side)!;
  return (
    cutB.side === opposite &&
    Math.abs(a.bounds[cutA.side] - b.bounds[cutB.side]) < EPSILON &&
    Math.min(cutA.to, cutB.to) - Math.max(cutA.from, cutB.from) > MIN_OVERLAP
  );
}

// ---------------------------------------------------------------------------------------------
// 3. Buildings to the right building
// ---------------------------------------------------------------------------------------------

/**
 * The building that a place's point belongs to, if any:
 *   1. the one it's in, or the largest if a building and a part of it overlap;
 *   2. the one whose courtyard it's in;
 *   3. the nearest one that wraps around it, such as a U-shaped bhawan.
 * Being near a building isn't enough: Century Gate isn't one, but there is one 14 m away.
 */
export function pickBuilding(buildings: Building[], point: LngLat): Building | undefined {
  const around = buildings.filter((building) => building.some(({ rings }) => isInRing(point, rings[0]!)));
  const solid = around.filter((building) => !isInCourtyard(point, building));
  if (solid.length > 0) return lowest(solid, (building) => -areaOf(building));
  if (around.length > 0) return lowest(around, areaOf);

  const wrapping = buildings.filter((building) => isWrappedBy(point, building));
  return lowest(wrapping, (building) => distanceTo(point, building));
}

/**
 * The buildings with these OSM ids, in the same order. One that isn't in the tiles is left empty.
 * `shown` is what an earlier call returned: its pieces fill in for tiles that aren't loaded now.
 */
export function listedBuildings(ids: readonly string[], loaded: Piece[], shown: Building[] = []): Building[] {
  return ids.map((osm, i) => {
    const pieces = loaded.filter((piece) => piece.osm === osm);
    const before = shown[i] ?? [];
    return larger([...pieces, ...piecesElsewhere(before, pieces)], before);
  });
}

/** The pieces shown before that the loaded ones don't replace. */
function piecesElsewhere(shown: Building, loaded: Piece[]): Piece[] {
  return shown.filter((piece) => !loaded.some((other) => boundsOverlap(piece.bounds, other.bounds)));
}

/**
 * What to show of a building, given what's found now and what's shown already.
 * Zoomed in, only some of its tiles are loaded. Never swap what's shown for a smaller part.
 * The 0.1% is for rounding, which differs a little between zooms.
 */
function larger(found: Building, shown: Building): Building {
  return areaOf(found) > areaOf(shown) * 1.001 ? found : shown;
}

/** Whether a point is in one of the building's courtyards. */
function isInCourtyard(point: LngLat, building: Building): boolean {
  return building.some(({ rings }) => rings.slice(1).some((ring) => isInRing(point, ring)));
}

/** Whether a point would be inside a rubber band stretched around the building. */
function isWrappedBy(point: LngLat, building: Building): boolean {
  return isInRing(point, convexHull(building.flatMap(({ rings }) => rings[0]!)));
}

/** The item with the lowest score, or undefined if there are no items. */
function lowest<T>(items: T[], score: (item: T) => number): T | undefined {
  const scores = items.map(score);
  return items[scores.indexOf(Math.min(...scores))];
}

// ---------------------------------------------------------------------------------------------
// 4. Drawing
// ---------------------------------------------------------------------------------------------

/** The walls of a piece as lines, without the cuts, which would show as lines through the building. */
export function wallsOf({ rings, bounds }: Piece): LngLat[][] {
  const isCut = (segment: Segment) => SIDES.some((s) => isOnSide(segment, bounds, s));
  return rings.flatMap((ring) => {
    const segments = segmentsOf(ring);
    const firstCut = segments.findIndex(isCut);
    if (firstCut === -1) return [ring];

    // Go around the ring from a cut on. Each wall then starts after a cut and runs to the next.
    const lines: LngLat[][] = [];
    let previousWasCut = true;
    for (const segment of [...segments.slice(firstCut), ...segments.slice(0, firstCut)]) {
      if (!isCut(segment)) {
        if (previousWasCut) lines.push([segment[0]]);
        lines.at(-1)!.push(segment[1]);
      }
      previousWasCut = isCut(segment);
    }
    return lines;
  });
}

// The highlight that's on the map now. Clearing an older one must not remove it.
let current: object | undefined;

/**
 * Highlights a place's listed buildings, or without a list the one at its point, if there is one.
 * Returns a function that removes this highlight again.
 */
export function highlightBuilding(
  map: MapLibreMap,
  point: LngLat,
  showEntrances: (doors: Entrance[]) => void,
  listed?: readonly string[],
): () => void {
  const self = {};
  current = self;
  let shown: Building[] = [];
  let entrances: Entrance[] = [];
  draw(map, []);

  const update = () => {
    if (current !== self || !map.getSource(SOURCE)) return;
    const found = listed ? findListed(map, listed, shown) : [findBuilding(map, point, shown[0] ?? [])];
    const isMore = found.some((building, i) => building.length > 0 && building !== shown[i]);
    shown = found;
    // Replacing the map's style removes the highlight layers and source.
    const pieces = shown.flat();
    const isLost = pieces.length > 0 && !map.getSource(HIGHLIGHT);
    if (isMore || isLost) draw(map, pieces);

    // A neighbouring tile can supply a door even when the outline hasn't changed.
    const osm = shown.flatMap((building) => building[0]?.osm ?? []);
    const next = osm.length > 0 ? entrancesFor(osm, map.querySourceFeatures(SOURCE, { sourceLayer: 'entrance' })) : [];
    if (JSON.stringify(next) !== JSON.stringify(entrances)) {
      entrances = next;
      showEntrances(entrances);
    }
  };

  // The map is idle when it has stopped moving and its tiles have loaded.
  map.on('idle', update);
  if (!map.isMoving() && map.areTilesLoaded()) update();

  return () => {
    map.off('idle', update);
    if (entrances.length) showEntrances([]);
    if (current !== self) return;
    current = undefined;
    draw(map, []);
  };
}

/** The buildings in the loaded tiles. */
function loadedFeatures(map: MapLibreMap): TileFeature[] {
  // MapLibre sets `tile` on these features, but leaves it out of its types.
  return map.querySourceFeatures(SOURCE, { sourceLayer: SOURCE_LAYER }) as unknown as TileFeature[];
}

/** Looks for the listed buildings in the loaded tiles, and adds what's already shown of them. */
function findListed(map: MapLibreMap, ids: readonly string[], shown: Building[]): Building[] {
  const features = loadedFeatures(map).filter(({ properties }) => ids.includes(properties?.osm as string));
  return listedBuildings(ids, toPieces(features), shown);
}

/** Looks for the building in the loaded tiles, and adds the pieces already shown from other tiles. */
function findBuilding(map: MapLibreMap, point: LngLat, shown: Building): Building {
  const loaded = toPieces(loadedFeatures(map));
  const kept = piecesElsewhere(shown, loaded);
  const buildings = groupPieces([...loaded, ...kept]);

  // With the point off screen its tile may be missing, and a building next door could be picked.
  const found = map.getBounds().contains(point)
    ? pickBuilding(buildings, point)
    : buildings.find((building) => kept.some((piece) => building.includes(piece)));
  return larger(found ?? [], shown);
}

/** Puts a building into the highlight layers. An empty one clears them. */
function draw(map: MapLibreMap, building: Building): void {
  const ids = new Set(building.flatMap(piece => piece.osm ?? []));
  drawGeometry(map, building.flatMap((piece) => [
    { type: 'Polygon' as const, coordinates: piece.rings },
    { type: 'MultiLineString' as const, coordinates: wallsOf(piece) },
  ]), [...ids]);
}

export function highlightOutline(map: MapLibreMap, { geometry, osm }: MappedBuilding): () => void {
  const show = () => {
    drawGeometry(map, [geometry, { type: 'MultiLineString', coordinates: polygons(geometry).flat() }], [osm]);
  };
  if (map.getSource('places')) show();
  map.on('style.load', show);
  return () => {
    map.off('style.load', show);
    drawGeometry(map, []);
  };
}

function drawGeometry(map: MapLibreMap, shapes: Geometry[], ids: string[] = []): void {
  if (map.getSource(SOURCE)) map.setGlobalStateProperty('selectedBuildings', ids);
  const data = { type: 'FeatureCollection' as const, features: shapes.map(feature) };
  const source = map.getSource<GeoJSONSource>(HIGHLIGHT);
  if (source) source.setData(data);
  else if (shapes.length > 0) {
    map.addSource(HIGHLIGHT, { type: 'geojson', data });
    addLayers(map);
  }
}

function feature<T>(geometry: T) {
  return { type: 'Feature' as const, properties: {}, geometry };
}

function highlightColor(isDark: boolean): string {
  return isDark ? LIGHT_BLUE : NAVY;
}

/** Repaints whichever highlight layers are present in the current style. */
export function updateBuildingHighlightTheme(
  map: Pick<MapLibreMap, 'getLayer' | 'setPaintProperty'>,
  isDark: boolean,
): void {
  const color = highlightColor(isDark);
  if (map.getLayer(HIGHLIGHT_FILL)) map.setPaintProperty(HIGHLIGHT_FILL, 'fill-color', color);
  if (map.getLayer(HIGHLIGHT_OUTLINE)) map.setPaintProperty(HIGHLIGHT_OUTLINE, 'line-color', color);
}

/** Adds the highlight right above the buildings, and so below all labels and the place dots. */
function addLayers(map: MapLibreMap): void {
  const layers = map.getStyle().layers;
  const buildings = layers.findLastIndex((l) => l.type === 'fill' && l['source-layer'] === SOURCE_LAYER);
  const above = buildings < 0 ? 'places' : layers[buildings + 1]?.id;
  const isDark =
    document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const color = highlightColor(isDark);

  map.addLayer(
    {
      id: HIGHLIGHT_FILL,
      type: 'fill',
      source: HIGHLIGHT,
      filter: ['==', ['geometry-type'], 'Polygon'],
      // Antialiasing would draw a thin line around each piece, and so through the building.
      paint: { 'fill-color': color, 'fill-opacity': 0.2, 'fill-antialias': false },
    },
    above,
  );
  map.addLayer(
    {
      id: HIGHLIGHT_OUTLINE,
      type: 'line',
      source: HIGHLIGHT,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': 3 },
    },
    above,
  );
}

// ---------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------

/** The straight parts of a ring, from each point to the next. */
function segmentsOf(ring: Ring): Segment[] {
  return ring.slice(1).map((end, i) => [ring[i]!, end]);
}

/** Whether two areas share more than an edge. */
function boundsOverlap(a: Bounds, b: Bounds): boolean {
  return (
    Math.min(a.east, b.east) - Math.max(a.west, b.west) > EPSILON &&
    Math.min(a.north, b.north) - Math.max(a.south, b.south) > EPSILON
  );
}

/** Whether a point is inside a ring: a line from it to the east then crosses the ring an odd number of times. */
export function isInRing([lng, lat]: LngLat, ring: Ring): boolean {
  const crossings = segmentsOf(ring).filter(
    ([a, b]) =>
      a[1] > lat !== b[1] > lat && lng < a[0] + ((lat - a[1]) / (b[1] - a[1])) * (b[0] - a[0]),
  );
  return crossings.length % 2 === 1;
}

/** The area of a building with its courtyards, in square degrees. Only good for comparing. */
function areaOf(building: Building): number {
  return building.reduce((sum, { rings }) => sum + ringArea(rings[0]!), 0);
}

/** The area inside a ring (the shoelace formula). */
function ringArea(ring: Ring): number {
  // Measured from the first point, because such small differences get lost in full coordinates.
  const [x, y] = ring[0]!;
  const doubled = segmentsOf(ring).reduce(
    (sum, [a, b]) => sum + (a[0] - x) * (b[1] - y) - (b[0] - x) * (a[1] - y),
    0,
  );
  return Math.abs(doubled) / 2;
}

/** The distance from a point to the nearest wall, in degrees of latitude. */
function distanceTo(point: LngLat, building: Building): number {
  const walls = building.flatMap(wallsOf).flatMap(segmentsOf);
  return Math.min(...walls.map((wall) => distanceToSegment(point, wall)));
}

/** The distance from a point to the nearest spot on a segment, in degrees of latitude. */
export function distanceToSegment([lng, lat]: LngLat, [a, b]: Segment): number {
  // A degree of longitude is shorter than a degree of latitude.
  const shrink = Math.cos((lat * Math.PI) / 180);
  const [ax, ay] = [(a[0] - lng) * shrink, a[1] - lat];
  const [dx, dy] = [(b[0] - a[0]) * shrink, b[1] - a[1]];
  // How far along the segment the nearest spot is, from 0 (at a) to 1 (at b).
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** The shape of a rubber band stretched around some points (Andrew's monotone chain algorithm). */
function convexHull(points: LngLat[]): Ring {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lower = hullSide(sorted);
  const upper = hullSide(sorted.reverse());
  return [...lower, ...upper, lower[0]!];
}

/** One side of the hull: walks along the points and drops each one that would make a dent. */
function hullSide(points: LngLat[]): LngLat[] {
  const side: LngLat[] = [];
  for (const p of points) {
    while (side.length > 1 && !turnsLeft(side.at(-2)!, side.at(-1)!, p)) side.pop();
    side.push(p);
  }
  return side.slice(0, -1); // The other side starts with this point.
}

function turnsLeft(a: LngLat, b: LngLat, c: LngLat): boolean {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
}
