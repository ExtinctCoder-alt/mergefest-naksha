import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isInsidePolygon } from './osm-place.ts';
import type { Indoor, RoomMatch } from '../src/rooms.ts';
import type { PlaceCollection } from '../src/places.ts';
import { normalizePlaceQuery } from '../src/search.ts';

function point(value: unknown): boolean {
  return Array.isArray(value) && value.length === 2 && value.every(n => Number.isFinite(n) && n >= 0 && n <= 100);
}

export function checkIndoor(data: Indoor): string[] {
  const errors: string[] = [];
  const ring = data.outline;
  if (!Array.isArray(ring) || ring.length < 4 || !ring.every(point) ||
      String(ring[0]) !== String(ring.at(-1))) return ['Expected a closed building outline'];
  if (!Object.keys(data.floors ?? {}).length || !Array.isArray(data.rooms)) return ['Expected floors and rooms'];
  const entrances = new Set<string>();
  for (const [id, floor] of Object.entries(data.floors)) {
    if (!floor.label?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(floor.checked) ||
        !Number.isFinite(Date.parse(floor.checked)) || !new Date(floor.checked).toISOString().startsWith(floor.checked)) {
      errors.push(`${id}: expected a floor label and real survey date`);
    }
    const facilities = Array.isArray(floor.facilities) ? floor.facilities : [];
    for (const facility of facilities) {
      if (facility.kind === 'entrance') entrances.add(facility.label);
    }
    const absent = floor.absent === undefined ? [] : floor.absent;
    if (!Array.isArray(absent) || !absent.every(kind => kind === 'lift' || kind === 'toilet')) {
      errors.push(`${id}: only lift and toilet can be marked absent`);
    }
    if (!facilities.some(f => f.kind === 'stairs')) errors.push(`${id}: missing stairs`);
    for (const kind of ['lift', 'toilet'] as const) {
      const present = facilities.some(f => f.kind === kind);
      const missing = Array.isArray(absent) && absent.includes(kind);
      if (!present && !missing) errors.push(`${id}: missing ${kind}`);
      if (present && missing) errors.push(`${id}: ${kind} is both present and absent`);
    }
    if (!Array.isArray(floor.corridors) || !floor.corridors.every(line => line.length >= 2 && line.every(point)) ||
        !Array.isArray(floor.facilities) || !floor.facilities.every(f => f.label?.trim() && point(f.at))) {
      errors.push(`${id}: invalid corridors or facilities`);
    }
  }
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const room of data.rooms) {
    if (!Object.hasOwn(data.floors, room.floor)) errors.push(`${room.id}: unknown floor`);
    if (!point(room.at) || !isInsidePolygon(room.at, [ring], [])) errors.push(`${room.id}: outside building`);
    if (room.labelAt !== undefined && !point(room.labelAt)) errors.push(`${room.id}: invalid label position`);
    if (!/^[a-z0-9-]+$/.test(room.id ?? '') || !room.label?.trim() || !room.entrance?.trim() || !room.directions?.trim() ||
        !Array.isArray(room.aliases) || !room.aliases.every(a => typeof a === 'string' && a.trim())) {
      errors.push(`${room.id}: incomplete room`);
      continue;
    }
    if (!entrances.has(room.entrance)) errors.push(`${room.id}: unknown entrance ${room.entrance}`);
    const label = normalizePlaceQuery(room.label);
    if (ids.has(room.id) || labels.has(label)) errors.push(`${room.id}: duplicate room`);
    ids.add(room.id);
    labels.add(label);
  }
  return errors;
}

export function indoorFiles(places: PlaceCollection): Record<string, string> {
  const dir = new URL('../data/indoor/', import.meta.url);
  const index: RoomMatch[] = [];
  const files: Record<string, string> = {};
  for (const file of existsSync(dir) ? readdirSync(dir).sort() : []) {
    if (!file.endsWith('.json')) continue;
    const building = file.slice(0, -5);
    const place = places.features.find(p => p.properties.id === building)?.properties;
    const source = readFileSync(new URL(file, dir), 'utf8');
    const data: Indoor = JSON.parse(source);
    if (!place?.osm || !/^(way|relation)\/[1-9]\d*$/.test(data.osm) || data.osm !== place.osm) throw new Error(`${file}: check place ID and footprint`);
    const errors = checkIndoor(data);
    if (errors.length) throw new Error(`${file}: ${errors.join(', ')}`);
    const buildingAliases = [...(place.aliases ?? []), ...(place.name_hi ? [place.name_hi] : [])];
    for (const { id, label, aliases, floor } of data.rooms) {
      index.push({ building, name: place.name, buildingAliases, id, label, aliases, floorLabel: data.floors[floor]!.label });
    }
    files[`indoor/${file}`] = source;
  }
  files['indoor/rooms.json'] = JSON.stringify(index);
  return files;
}
