import { EVENT_HASH_PREFIX } from './event-link.ts';
import { LIST_HASH_PREFIX } from './list-link.ts';
import { ROOM_HASH_PREFIX } from './room-link.ts';
import type { Place } from './places.ts';

const BUILDING_PREFIX = 'building/';

export function buildingHash(osm: string): string {
  return `#${BUILDING_PREFIX}${osm}`;
}

export function resolveBuildingLink(hash: string, places: readonly Place[]) {
  if (!hash.startsWith(`#${BUILDING_PREFIX}`)) return;
  const osm = hash.slice(BUILDING_PREFIX.length + 1);
  if (!/^(way|relation)\/[1-9]\d*$/.test(osm)) {
    return { place: undefined, notice: 'Invalid building link.' };
  }
  const place = places.find(({ properties }) => properties.osm === osm || properties.buildings?.includes(osm));
  return place ? { place } : { place: undefined, building: osm };
}

/** The id a building is saved under, next to the ids of places. A place's id never has a "/". */
export function savedBuildingId(osm: string): string {
  return BUILDING_PREFIX + osm;
}

/**
 * The current id of a saved place or building, or undefined if it's gone. A building that is now
 * in the directory becomes that place. `known` has the mapped buildings' OSM ids once they've
 * loaded. Until then every building is kept, as nothing says it's gone.
 */
export function resolveSavedSelection(
  id: string,
  places: readonly Place[],
  resolvePlace: (id: string) => string | undefined,
  known?: { has(osm: string): boolean },
): string | undefined {
  const link = resolveBuildingLink(`#${id}`, places);
  if (!link) return resolvePlace(id);
  if (link.place) return link.place.properties.id;
  return link.building && (!known || known.has(link.building)) ? id : undefined;
}

/**
 * Parses a place id from a URL hash (for example "#central-library" -> "central-library").
 * Returns undefined when the hash is empty or cannot be decoded.
 */
export function parsePlaceId(hash: string): string | undefined {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (['pin=', EVENT_HASH_PREFIX, LIST_HASH_PREFIX, ROOM_HASH_PREFIX, BUILDING_PREFIX].some((prefix) => trimmed.startsWith(prefix))) return undefined;

  try {
    const decoded = decodeURIComponent(trimmed).trim();
    return decoded || undefined;
  } catch {
    return undefined;
  }
}

/** Reads `/place/<id>/` independently of the existing hash based selection. */
export function parsePlacePath(pathname: string): string | undefined {
  const match = /(?:^|\/)place\/([^/]+)\/?$/.exec(pathname);
  if (!match) return undefined;
  try { return decodeURIComponent(match[1]!).trim() || undefined; } catch { return undefined; }
}

/** Hash selection wins when present; clearing it on a place page returns to that page's place. */
export function selectedPlaceId(pathname: string, hash: string): string | undefined {
  if (hash.startsWith('#pin=') || hash.startsWith(`#${LIST_HASH_PREFIX}`) || hash.startsWith(`#${ROOM_HASH_PREFIX}`) || hash.startsWith(`#${BUILDING_PREFIX}`)) return undefined;
  return parsePlaceId(hash) ?? parsePlacePath(pathname);
}

/** Builds the URL hash for a place id. */
export function formatPlaceHash(id: string): string {
  return `#${encodeURIComponent(id)}`;
}

/**
 * Builds the full link to a place, keeping the path (e.g. PR previews) and query (e.g. `?date=`).
 */
export function placeShareUrl(
  location: Pick<Location, 'origin' | 'pathname' | 'search'>,
  id: string,
): string {
  return `${location.origin}${location.pathname}${location.search}${formatPlaceHash(id)}`;
}

/** Builds a relative URL with the hash cleared, preserving pathname (e.g. PR preview paths) and query. */
export function clearedPlaceUrl(location: Pick<Location, 'pathname' | 'search'>): string {
  return `${location.pathname}${location.search}`;
}
