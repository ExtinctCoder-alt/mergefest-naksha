import { distanceMeters, type LngLat } from './campus.ts';
import type { Place } from './places.ts';

export const NEARBY_RADIUS_METERS = 300;
export const NEARBY_LIMIT = 3;
export const MAP_PICK_RADIUS_METERS = 100;

const DIRECTIONS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
] as const;

export type Direction = (typeof DIRECTIONS)[number];

export interface NearbyPlace {
  place: Place;
  meters: number;
  direction: Direction;
}

/** A distance rounded to the nearest 10 m, and never less than 10 m. */
export function roundDistance(meters: number): number {
  return Math.max(10, Math.round(meters / 10) * 10);
}

/** Which way `to` is from `from`, as one of eight compass directions. */
export function directionBetween([fromLng, fromLat]: LngLat, [toLng, toLat]: LngLat): Direction {
  const midLatitude = ((fromLat + toLat) / 2) * Math.PI / 180;
  const east = (toLng - fromLng) * Math.cos(midLatitude);
  const north = toLat - fromLat;
  // 0° is north and 90° is east, so each direction covers 45° around its centre.
  const degrees = (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
  return DIRECTIONS[Math.round(degrees / 45) % DIRECTIONS.length]!;
}

/**
 * Up to `limit` other places within `radius` metres of `place`, nearest first.
 * Places at the same distance are ordered by name, then id, so the list is
 * always the same whatever order the places come in.
 */
export function nearbyPlaces(
  place: Place,
  places: readonly Place[],
  { radius = NEARBY_RADIUS_METERS, limit = NEARBY_LIMIT }: { radius?: number; limit?: number } = {},
): NearbyPlace[] {
  const from = place.geometry.coordinates;
  return places
    .filter((other) => other.properties.id !== place.properties.id)
    .map((other) => ({ place: other, meters: distanceMeters(from, other.geometry.coordinates) }))
    .filter(({ meters }) => meters <= radius)
    // Compared to the centimetre, so two places the same distance away aren't
    // ordered by a rounding error in the maths.
    .sort((a, b) =>
      Math.round(a.meters * 100) - Math.round(b.meters * 100)
      || a.place.properties.name.localeCompare(b.place.properties.name, 'en')
      || a.place.properties.id.localeCompare(b.place.properties.id, 'en'))
    .slice(0, limit)
    .map(({ place: other, meters }) => ({
      place: other,
      meters,
      direction: directionBetween(from, other.geometry.coordinates),
    }));
}
export function nearestPlace(
  center: LngLat,
  places: readonly Place[],
  { radius = MAP_PICK_RADIUS_METERS }: { radius?: number } = {},
): NearbyPlace | undefined {
  const nearest = places
    .map((place) => ({
      place,
      meters: distanceMeters(center, place.geometry.coordinates),
    }))
    .filter(({ meters }) => meters <= radius)
    .sort(
      (a, b) =>
        Math.round(a.meters * 100) - Math.round(b.meters * 100) ||
        a.place.properties.name.localeCompare(b.place.properties.name, 'en') ||
        a.place.properties.id.localeCompare(b.place.properties.id, 'en'),
    )[0];

  if (!nearest) return undefined;

  return {
    ...nearest,
    direction: directionBetween(center, nearest.place.geometry.coordinates),
  };
}
/** "about 120 m south" */
export function describeNearby({ meters, direction }: NearbyPlace): string {
  return `about ${roundDistance(meters)} m ${direction}`;
}
export function describeMapPlace(
  { place, meters, direction }: NearbyPlace,
  name = place.properties.name,
): string {
  return `${name}, ${roundDistance(meters)} m ${direction}`;
}