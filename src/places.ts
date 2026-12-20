import { distanceMeters, distanceToCampusBoundary, isOnCampus, type LngLat } from './campus.ts';
import { CATEGORIES, isCategory, type Category } from './categories.ts';
import { parseOpeningHours } from './opening-hours.ts';
import { normalizePlaceQuery } from './search.ts';

export type Importance = 1 | 2 | 3;

export interface PlaceProperties {
  id: string;
  name: string;
  category: Category;
  osm?: string;
  opening_hours?: string;
  aliases?: string[];
  keywords?: string[];
  importance?: Importance;
}

export interface Place {
  type: 'Feature';
  properties: PlaceProperties;
  geometry: { type: 'Point'; coordinates: LngLat };
}

export interface PlaceCollection {
  type: 'FeatureCollection';
  features: Place[];
}

export interface RankedPlaceProperties extends PlaceProperties {
  _importance: Importance;
  _sortKey: number;
}

export interface RankedPlace {
  type: 'Feature';
  properties: RankedPlaceProperties;
  geometry: { type: 'Point'; coordinates: LngLat };
}

export interface RankedPlaceCollection {
  type: 'FeatureCollection';
  features: RankedPlace[];
}

export interface PlaceGroup {
  category: Category;
  places: Place[];
}

const CATEGORY_DEFAULT_IMPORTANCE: Record<Category, Importance> = {
  academic: 1,
  landmark: 1,
  health: 1,
  bhawan: 2,
  'student-life': 2,
  sports: 2,
  services: 3,
  food: 3,
};

export function placeImportance(place: Pick<Place, 'properties'>): Importance {
  return place.properties.importance ?? CATEGORY_DEFAULT_IMPORTANCE[place.properties.category];
}

export function rankPlaces(collection: PlaceCollection): RankedPlaceCollection {
  const sorted = [...collection.features].sort((a, b) => {
    const diff = placeImportance(a) - placeImportance(b);
    if (diff !== 0) return diff;
    return a.properties.name.localeCompare(b.properties.name, 'en', { numeric: true, sensitivity: 'base' });
  });

  const rankById = new Map<string, number>();
  sorted.forEach((place, index) => rankById.set(place.properties.id, index));

  return {
    type: 'FeatureCollection',
    features: collection.features.map((place) => {
      const importance = placeImportance(place);
      const rank = rankById.get(place.properties.id) ?? 0;
      return {
        ...place,
        properties: {
          ...place.properties,
          _importance: importance,
          _sortKey: -(4 - importance) * 1000 + rank,
        },
      };
    }),
  };
}

/** Groups places by category, in the order of CATEGORIES, with each group sorted by name. */
export function groupPlaces(places: Place[]): PlaceGroup[] {
  return (Object.keys(CATEGORIES) as Category[])
    .map((category) => ({
      category,
      places: places
        .filter((place) => place.properties.category === category)
        .sort((a, b) =>
          a.properties.name.localeCompare(b.properties.name, 'en', { numeric: true, sensitivity: 'base' }),
        ),
    }))
    .filter((group) => group.places.length > 0);
}

/** Counts places in each category, keeping zero for categories with none. */
export function countByCategory(places: readonly Pick<Place, 'properties'>[]): Record<Category, number> {
  const counts = Object.fromEntries((Object.keys(CATEGORIES) as Category[]).map((key) => [key, 0])) as Record<
    Category,
    number
  >;
  for (const place of places) {
    if (isCategory(place.properties.category)) {
      counts[place.properties.category] += 1;
    }
  }
  return counts;
}

export const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const OSM_PATTERN = /^(node|way|relation)\/[1-9][0-9]*$/;
const KNOWN_PROPERTIES = new Set(['id', 'name', 'category', 'osm', 'opening_hours', 'aliases', 'keywords', 'importance']);

export function isImportance(value: unknown): value is Importance {
  return value === 1 || value === 2 || value === 3;
}

/** Converts a place name into a lowercase hyphenated id. */
export function nameToId(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isPlaceId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

/**
- Checks parsed places.geojson and returns one message per problem.
- An empty list means the data is fine.
 */

export const SAME_NAME_RADIUS_METERS = 100;
export const SAME_SPOT_METERS = 5;

export interface PlaceToCompare {
  label: string;
  name: string;
  osm?: string;
  coords: LngLat;
}

/** Returns one message per pair of places that look like the same place. */
export function findDuplicatePlaces(places: PlaceToCompare[]): string[] {
  const messages: string[] = [];
  for (let i = 0; i < places.length; i++) {
    for (let j = i + 1; j < places.length; j++) {
      const a = places[i]!;
      const b = places[j]!;
      const distance = distanceMeters(a.coords, b.coords);
      const reasons: string[] = [];
      if (a.osm !== undefined && a.osm === b.osm) {
        reasons.push(`both use osm "${a.osm}"`);
      }
      if (normalizePlaceQuery(a.name) === normalizePlaceQuery(b.name) && distance < SAME_NAME_RADIUS_METERS) {
        reasons.push(`same name, ${Math.round(distance)} m apart`);
      }
      if (distance < SAME_SPOT_METERS) {
        reasons.push(`only ${distance.toFixed(1)} m apart`);
      }
      if (reasons.length > 0) {
        messages.push(`${a.label} and ${b.label} look like the same place: ${reasons.join('; ')}.`);
      }
    }
  }
  return messages;
}

export function validatePlaces(data: unknown): string[] {
  if (!isObject(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    return ['The file must be a GeoJSON FeatureCollection with a "features" list.'];
  }

  const errors: string[] = [];
  const seen = new Set<string>();
  const toCompare: PlaceToCompare[] = [];
  const aliasOwners = new Map<string, number>();

  data.features.forEach((feature: unknown, index: number) => {
    const where = `Feature ${index + 1}`;
    let isNewId = false;
    if (!isObject(feature) || feature.type !== 'Feature') {
      errors.push(`${where}: must be a GeoJSON Feature.`);
      return;
    }

    const props = feature.properties;
    if (!isObject(props)) {
      errors.push(`${where}: has no "properties".`);
      return;
    }
    const label = typeof props.id === 'string' && props.id ? `"${props.id}"` : where;

    if (!isPlaceId(props.id)) {
      errors.push(`${label}: "id" must be lowercase words joined by hyphens, like "central-library".`);
    } else if (seen.has(props.id)) {
      errors.push(`${label}: another place already uses this id.`);
    } else {
      seen.add(props.id);
      isNewId = true;
    }

    if (typeof props.name !== 'string' || props.name.trim() === '') {
      errors.push(`${label}: "name" is missing.`);
    } else if (props.name !== props.name.trim()) {
      errors.push(`${label}: "name" has spaces at the start or end.`);
    }

    if (!isCategory(props.category)) {
      const allowed = Object.keys(CATEGORIES).join(', ');
      errors.push(`${label}: "category" must be one of: ${allowed}.`);
    }

    if (props.osm !== undefined && (typeof props.osm !== 'string' || !OSM_PATTERN.test(props.osm))) {
      errors.push(`${label}: "osm" must look like "way/289730185" (node, way or relation, then the id).`);
    }

    if (props.opening_hours !== undefined) {
      if (typeof props.opening_hours !== 'string' || parseOpeningHours(props.opening_hours) === null) {
        errors.push(
          `${label}: "opening_hours" must use OpenStreetMap format like "Mo-Fr 09:00-17:00; Sa 09:00-14:00".`,
        );
      }
    }

    if (props.importance !== undefined && !isImportance(props.importance)) {
      errors.push(`${label}: "importance" must be 1 (major landmark), 2 (standard), or 3 (minor).`);
    }

    if (props.keywords !== undefined) {
      if (!Array.isArray(props.keywords) ||
          props.keywords.some((word) => typeof word !== 'string' || normalizePlaceQuery(word).length < 3)) {
        errors.push(`${label}: "keywords" must be a list of strings with at least three characters each, excluding dots and spaces.`);
      }
    }

    if (props.aliases !== undefined) {
      if (!Array.isArray(props.aliases)) {
        errors.push(`${label}: "aliases" must be a list of nonempty strings.`);
      } else {
        for (const alias of props.aliases) {
          const key = typeof alias === 'string' ? normalizePlaceQuery(alias) : '';
          if (!key) {
            errors.push(`${label}: each alias must be a nonempty string.`);
            continue;
          }
          const owner = aliasOwners.get(key);
          if (owner !== undefined && owner !== index) {
            errors.push(`${label}: another place already uses the alias ${JSON.stringify(alias)}.`);
          } else {
            aliasOwners.set(key, index);
          }
        }
      }
    }

    for (const key of Object.keys(props)) {
      if (!KNOWN_PROPERTIES.has(key)) {
        errors.push(`${label}: unknown property "${key}". New properties must be added to src/places.ts first.`);
      }
    }

    const geometry = feature.geometry;
    if (!isObject(geometry) || geometry.type !== 'Point') {
      errors.push(`${label}: "geometry" must be a Point.`);
      return;
    }
    const coords = geometry.coordinates;
    if (
      !Array.isArray(coords) ||
      coords.length !== 2 ||
      !coords.every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      errors.push(`${label}: "coordinates" must be [longitude, latitude].`);
    } else if (!isOnCampus(coords as LngLat)) {
      const flipped = isOnCampus([coords[1], coords[0]] as LngLat);
      errors.push(
        flipped
          ? `${label}: longitude and latitude are swapped. GeoJSON puts longitude (about 77.89) first.`
          : `${label}: is about ${Math.round(distanceToCampusBoundary(coords as LngLat))} m outside the IITR campus.`,
      );
    }

    if (isNewId && typeof props.name === 'string' && props.name.trim() !== '' && Array.isArray(coords)
      && coords.length === 2 && coords.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      toCompare.push({
        label,
        name: props.name,
        osm: typeof props.osm === 'string' ? props.osm : undefined,
        coords: coords as LngLat,
      });
    }
  });

  errors.push(...findDuplicatePlaces(toCompare));
  return errors;
}

/**
- The canonical text of places.geojson: one place per line sorted by id,
- so that two pull requests adding different places rarely conflict.
 */
export function formatPlaces(collection: PlaceCollection): string {
  const sorted = [...collection.features].sort((a, b) => compareIds(a.properties.id, b.properties.id));
  const lines = sorted.map((f) => {
    const { id, name, category, osm, opening_hours, aliases, keywords, importance } = f.properties;
    const properties: PlaceProperties = {
      id,
      name,
      category,
      ...(osm ? { osm } : {}),
      ...(opening_hours ? { opening_hours } : {}),
      ...(aliases ? { aliases } : {}),
      ...(keywords ? { keywords } : {}),
      ...(importance !== undefined ? { importance } : {}),
    };
    const [lng, lat] = f.geometry.coordinates;
    const coordinates = [round(lng), round(lat)];
    return '  ' + JSON.stringify({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });
  });
  return `{"type": "FeatureCollection", "features": [\n${lines.join(',\n')}\n]}\n`;
}

function compareIds(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);
}

// Six decimal places is about 10 cm, more than enough for a building.
function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
