import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { isBuildingUse } from '../src/building-use.ts';
import { tilePaths } from './map-data.ts';
import { parseMapSearch, type MapResult } from '../src/map-search.ts';
import { parseBuildings, polygons, type MappedBuilding } from '../src/buildings.ts';
import { distanceToSegment, toPieces, wallsOf, type TileFeature } from '../src/building-highlight.ts';
import { distanceMeters, type LngLat } from '../src/campus.ts';
import { clipLine } from './map-search.ts';

const minimum = { building: 4000, namedBuildings: 50, gate: 30, path: 60, road: 1000, landcover: 45, poi: 60 };
// Places on the map, so a tile build that ignores them can't pass.
const academic = ['relation/8255183', 'way/289730185', 'way/309750616'];

export function checkDimensions(properties: Record<string, unknown>, path: string) {
  const { render_height: top, render_base: base } = properties;
  if (typeof top !== 'number' || !Number.isFinite(top) || typeof base !== 'number'
    || !Number.isFinite(base) || base < 0 || base >= top) {
    throw new Error(`Invalid building dimensions for ${properties.osm} in ${path}`);
  }
  for (const key of ['height', 'min_height', 'building:levels', 'building:min_level']) {
    const value = properties[key];
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
      throw new Error(`Invalid ${key} for ${properties.osm} in ${path}`);
    }
  }
}

export function checkCampusSvg(directory: string, allowLegacy = false) {
  const file = join(directory, 'campus.svg');
  if (allowLegacy && !existsSync(file)) return;
  const svg = readFileSync(file);
  if (!svg.length) throw new Error('Empty campus.svg');
  const gzipBytes = gzipSync(svg).length;
  if (gzipBytes >= 100_000) throw new Error(`campus.svg must be under 100 KB gzipped, got ${gzipBytes} bytes`);
  console.log('campus.svg', { bytes: svg.length, gzipBytes });
}

// At zoom 17 a 4096-unit tile spans about 265 m here (6.5 cm per unit).
// One metre leaves room for rounding, simplification and cuts at tile edges.
const toleranceMetres = 1;
const searchLayers = { Road: 'road', Path: 'path', Gate: 'gate', Landmark: 'poi' };
const indexedLayers = new Set(['building', ...Object.values(searchLayers)]);
type NamedFeature = TileFeature & { layer: string };

function coveredBy(lines: LngLat[][], others: LngLat[][]): boolean {
  const segments = others.flatMap(line => line.slice(1).map((end, i): [LngLat, LngLat] => [line[i]!, end]));
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const start = line[i - 1]!, end = line[i]!;
      const steps = Math.max(1, Math.ceil(distanceMeters(start, end) / toleranceMetres));
      // Test the interior too: matching endpoints can hide a shortcut across a bend.
      for (let j = 0; j <= steps; j++) {
        const point: LngLat = [
          start[0] + (end[0] - start[0]) * j / steps,
          start[1] + (end[1] - start[1]) * j / steps,
        ];
        if (!segments.some(s => distanceToSegment(point, s) * 111_320 <= toleranceMetres)) return false;
      }
    }
  }
  return true;
}

function sameLines(index: LngLat[][], tiles: LngLat[][]): boolean {
  return coveredBy(index, tiles) && coveredBy(tiles, index);
}

export function checkSearchGeometry(entries: MapResult[], buildings: MappedBuilding[], features: NamedFeature[]) {
  const errors: string[] = [];
  const pieces = (layer: string, id: string) => features.filter(f => f.layer === layer && f.properties?.osm === id);
  for (const { name, osm, otherWays = [], kind, geometry } of entries) {
    const refs = [osm, ...otherWays];
    const label = `map-search.json: ${name} (${refs.join(', ')})`;
    if (geometry.type === 'Point') {
      const points = pieces(searchLayers[kind], osm);
      if (!points.length || !points.every(({ geometry: g }) =>
        g.type === 'Point' && distanceMeters(geometry.coordinates, g.coordinates as LngLat) <= toleranceMetres)) {
        errors.push(`${label} missing or displaced point at zoom 17`);
      }
      continue;
    }
    const parts = refs.map(ref =>
      pieces(searchLayers[kind], ref).flatMap(({ geometry: g }) => {
        if (g.type === 'LineString') return clipLine(g.coordinates as LngLat[]);
        if (g.type === 'MultiLineString') return (g.coordinates as LngLat[][]).flatMap(clipLine);
        return [];
      }));
    const missing = refs.filter((_, i) => !parts[i]!.length);
    if (missing.length) errors.push(`${label} missing line for ${missing.join(', ')} at zoom 17`);
    else if (!sameLines(geometry.coordinates, parts.flat())) errors.push(`${label} line differs from zoom 17 tiles`);
  }
  for (const { name, osm, geometry } of buildings) {
    const walls = toPieces(pieces('building', osm)).flatMap(wallsOf);
    if (!sameLines(polygons(geometry).flat(), walls)) {
      errors.push(`buildings.json: ${name} (${osm}) missing or displaced walls at zoom 17`);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
}

export function checkMap(directory: string, allowLegacy = false) {
  let tiles = 0;
  let hasStairDetails = false;
  const features: NamedFeature[] = [];
  const zooms = new Map<string, Map<string, Set<string>>>();
  for (const path of tilePaths()) {
    const [zoom, x, y] = path.split('/');
    if (!zoom || !x || !y) throw new Error(`Invalid tile path: ${path}`);
    const layers = zooms.get(zoom) ?? new Map<string, Set<string>>();
    zooms.set(zoom, layers);
    const data = readFileSync(join(directory, path));
    tiles++;
    const tile = new VectorTile(new PbfReader(data));
    for (const [name, layer] of Object.entries(tile.layers)) {
      const ids = layers.get(name) ?? new Set<string>();
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        if (!feature.loadGeometry().length) throw new Error(`Empty geometry in ${path}`);
        const { osm, name: label, use } = feature.properties;
        if (typeof osm !== 'string') throw new Error(`Missing OSM reference in ${path}`);
        if (zoom === '17' && label && indexedLayers.has(name)) {
          const id = { x: Number(x), y: parseInt(y, 10), z: 17 };
          const { geometry, properties } = feature.toGeoJSON(id.x, id.y, id.z);
          features.push({ layer: name, tile: id, geometry, properties });
        }
        if (name === 'building') {
          if (!isBuildingUse(use)) throw new Error(`Building ${osm} has no known use in ${path}: ${use}`);
          if (academic.includes(osm) && use !== 'academic') throw new Error(`${osm} should be academic, got ${use}`);
        }
        ids.add(osm);
        if (zoom === '17' && name === 'path' && feature.properties.kind === 'steps'
          && feature.properties.step_count && feature.properties.ramp && feature.properties.handrail) {
          hasStairDetails = true;
        }
        if (name === 'building') checkDimensions(feature.properties, path);
        if (name === 'building' && label) {
          const named = layers.get('namedBuildings') ?? new Set<string>();
          named.add(osm);
          layers.set('namedBuildings', named);
        }
      }
      layers.set(name, ids);
    }
  }
  for (const [zoom, layers] of zooms) {
    for (const [name, min] of Object.entries(minimum)) {
      const count = layers.get(name)?.size ?? 0;
      if (count < min) throw new Error(`Zoom ${zoom}: expected at least ${min} ${name}, got ${count}`);
    }
    for (const ref of academic) {
      if (!layers.get('building')?.has(ref)) throw new Error(`Missing campus building: ${ref}`);
    }
    if (!layers.get('landcover')?.has('way/1110093487')) throw new Error('Missing Institute Hospital grounds');
    if (!layers.get('gate')?.has('node/2932791822')) throw new Error('Missing Century Gate');
    // Court markings are drawn from zoom 16. The tennis courts east of LBS are
    // a full-size court each, so they always get markings.
    if (Number(zoom) >= 16) {
      const marked = layers.get('marking') ?? new Set<string>();
      if (marked.size < 5) throw new Error(`Zoom ${zoom}: expected markings on at least 5 fields, got ${marked.size}`);
      if (!marked.has('way/1221813682')) throw new Error(`Zoom ${zoom}: missing tennis court markings (way/1221813682)`);
    }
    console.log(zoom, Object.fromEntries([...layers].map(([name, refs]) => [name, refs.size])));
  }
  if (!hasStairDetails) throw new Error('Missing step count, ramp and handrail data in campus tiles');
  const index = join(directory, 'map-search.json');
  let entries: MapResult[] = [];
  if (!allowLegacy || existsSync(index)) {
    const data = readFileSync(index);
    entries = parseMapSearch(JSON.parse(data.toString()));
    if (!entries.length) throw new Error('Empty map search index');
    console.log('map-search.json', { entries: entries.length, bytes: data.length, gzipBytes: gzipSync(data).length });
  }
  const buildings = parseBuildings(JSON.parse(readFileSync(join(directory, 'buildings.json'), 'utf8')));
  checkSearchGeometry(entries, buildings, features);
  for (const file of ['OFL.txt', 'Noto Sans Medium/0-255.pbf']) {
    const size = statSync(join(directory, 'fonts', file)).size;
    if (!size) throw new Error(`Missing font data: ${file}`);
  }
  checkCampusSvg(directory, allowLegacy);
  const bytes = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);
  if (bytes > 10_000_000) throw new Error('Basemap exceeds 10 MB');
  console.log({ tiles, buildings: buildings.length, bytes });
}

if (import.meta.main) checkMap('public/map', process.argv.includes('--allow-legacy'));
