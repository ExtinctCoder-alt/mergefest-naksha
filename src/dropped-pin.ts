import { CAMPUS_CENTER, distanceMeters, MAP_BOUNDS, type LngLat } from './campus.ts';
import { decodeDigipin, encodeDigipin, formatDigipin, parseDigipin } from './digipin.ts';
import type { Place } from './places.ts';

/**
 * A pin someone dropped. It sits at the centre of its DIGIPIN cell, so the
 * person who opens a shared link sees it exactly where the sharer did.
 */
export type DroppedPin = { code: string; point: LngLat; name?: string };

const PIN_HASH_PREFIX = '#pin=';

export const PIN_NAME_LENGTH = 60;

/** Whether a spot is inside the area this map shows. */
function isOnMap([lng, lat]: LngLat): boolean {
  const [[west, south], [east, north]] = MAP_BOUNDS;
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

/** The pin for a spot on the map, or undefined for a spot outside it. */
export function pinAt(point: LngLat): DroppedPin | undefined {
  if (!isOnMap(point)) return undefined;
  const code = encodeDigipin(point[1], point[0]);
  if (!code) return undefined;
  // The pin sits at its cell's centre, and that is what lookUpPin checks, so
  // check it here too: near the edge, the centre can be off the map.
  const pin = pinFromCode(code);
  return isOnMap(pin.point) ? pin : undefined;
}

function pinFromCode(code: string): DroppedPin {
  const { lat, lng } = decodeDigipin(code)!;
  return { code, point: [lng, lat] };
}

/**
 * A pin's name on one line and within the limit, or undefined when nothing readable is left.
 * Anyone can write a link, so this also drops the characters that reverse or hide text.
 */
export function cleanPinName(text: string): string | undefined {
  const line = text.replace(/[\p{Cs}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  const name = [...line].slice(0, PIN_NAME_LENGTH).join('').trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : undefined;
}

export function namePin({ code, point }: DroppedPin, text: string): DroppedPin {
  const name = cleanPinName(text);
  return name ? { code, point, name } : { code, point };
}

/** "#pin=CPM235JP5M", or "#pin=CPM235JP5M/Picnic%20spot" when the pin has a name. */
export function formatPinHash(pin: DroppedPin): string {
  return `${PIN_HASH_PREFIX}${pin.code}${pin.name ? `/${encodeURIComponent(pin.name)}` : ''}`;
}

export type PinLookup =
  | { pin: DroppedPin }
  | { error: string };

/**
 * Reads a pin from a DIGIPIN, typed or from a link.
 * A code that isn't valid, or a spot outside this map, gives a message to show
 * instead, so a broken link never puts a pin in the wrong place.
 */
export function lookUpPin(input: string): PinLookup {
  const code = parseDigipin(input);
  if (!code) return { error: 'This pin link is broken: its DIGIPIN isn\'t a valid code.' };
  const pin = pinFromCode(code);
  if (!isOnMap(pin.point)) {
    const away = describeDistance(distanceMeters(pin.point, CAMPUS_CENTER));
    return { error: `DIGIPIN ${formatDigipin(code)} is ${away} from campus, outside this map.` };
  }
  return { pin };
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return '';
  }
}

/** The pin in a link's hash, or undefined when the hash isn't a pin's. A damaged name is left out. */
export function pinFromHash(hash: string): PinLookup | undefined {
  if (!hash.startsWith(PIN_HASH_PREFIX)) return undefined;
  // A DIGIPIN never contains "/", so the rest is the name, even if an app has unescaped it.
  const [code = '', ...name] = hash.slice(PIN_HASH_PREFIX.length).split('/');
  const found = lookUpPin(decode(code));
  return 'pin' in found ? { pin: namePin(found.pin, decode(name.join('/'))) } : found;
}

/** The link to a pin, keeping the path (e.g. PR previews) and query. */
export function pinShareUrl(
  location: Pick<Location, 'origin' | 'pathname' | 'search'>,
  pin: DroppedPin,
): string {
  return `${location.origin}${location.pathname}${location.search}${formatPinHash(pin)}`;
}

/** "40 m", "350 m", "1.2 km" or "12 km". */
export function describeDistance(meters: number): string {
  if (meters < 100) return `${Math.round(meters / 5) * 5} m`;
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  if (meters < 10_000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 1000)} km`;
}

/** "40 m from Lecture Hall Complex", or "At Main Building" when it's right there. */
export function describeNearestPlace(
  places: readonly Place[],
  point: LngLat,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): string | undefined {
  let nearest: Place | undefined;
  let nearestMeters = Number.POSITIVE_INFINITY;
  for (const place of places) {
    const meters = distanceMeters(point, place.geometry.coordinates);
    if (meters < nearestMeters) {
      nearest = place;
      nearestMeters = meters;
    }
  }
  if (!nearest) return undefined;
  const name = getPlaceName(nearest);
  return nearestMeters < 10 ? `At ${name}` : `${describeDistance(nearestMeters)} from ${name}`;
}

/** "29.86490° N, 77.89650° E": five decimals is about a metre. */
export function formatCoordinates([lng, lat]: LngLat): string {
  return `${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E`;
}
