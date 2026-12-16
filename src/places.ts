import { isOnCampus, type LngLat } from './campus.ts';
import { CATEGORIES, isCategory, type Category } from './categories.ts';
import { parseOpeningHours } from './opening-hours.ts';

export interface PlaceProperties {
  id: string;
  name: string;
  category: Category;
  osm?: string;
  opening_hours?: string;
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

export interface PlaceGroup {
  category: Category;
  places: Place[];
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

const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const OSM_PATTERN = /^(node|way|relation)\/[1-9][0-9]*$/;
const KNOWN_PROPERTIES = new Set(['id', 'name', 'category', 'osm', 'opening_hours']);

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isPlaceId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

/**
 * Checks parsed places.geojson and returns one message per problem.
 * An empty list means the data is fine.
 */
export function validatePlaces(data: unknown): string[] {
  if (!isObject(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    return ['The file must be a GeoJSON FeatureCollection with a "features" list.'];
  }

  const errors: string[] = [];
  const seen = new Set<string>();

  data.features.forEach((feature: unknown, index: number) => {
    const where = `Feature ${index + 1}`;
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
          : `${label}: is outside the IITR campus.`,
      );
    }
  });

  return errors;
}

/**
 * The canonical text of places.geojson: one place per line, so that two pull
 * requests adding different places rarely conflict.
 */
export function formatPlaces(collection: PlaceCollection): string {
  const lines = collection.features.map((f) => {
    const { id, name, category, osm, opening_hours } = f.properties;
    const properties: PlaceProperties = {
      id,
      name,
      category,
      ...(osm ? { osm } : {}),
      ...(opening_hours ? { opening_hours } : {}),
    };
    const [lng, lat] = f.geometry.coordinates;
    const coordinates = [round(lng), round(lat)];
    return '  ' + JSON.stringify({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });
  });
  return `{"type": "FeatureCollection", "features": [\n${lines.join(',\n')}\n]}\n`;
}

// Six decimal places is about 10 cm, more than enough for a building.
function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
