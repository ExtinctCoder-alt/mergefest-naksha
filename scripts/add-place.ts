// Fetches a place from the OpenStreetMap API and adds it to data/places.geojson.
// Run with: npm run add-place -- <node|way|relation>/<id> --category <category>
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CATEGORIES, isCategory } from '../src/categories.ts';
import { formatPlaces, validatePlaces, type PlaceCollection } from '../src/places.ts';
import {
  osmApiUrl,
  parseOsmApiResponse,
  parseOsmRef,
  placeFromOsmResponse,
  type OsmApiResponse,
} from './osm-place.ts';

const USER_AGENT = 'naksha-add-place/0.1.0 (https://github.com/IMGIITRoorkee/mergefest-naksha)';
const PLACES_FILE = new URL('../data/places.geojson', import.meta.url);

function printUsage(): void {
  const categories = Object.keys(CATEGORIES).join(', ');
  console.log(
    [
      'Usage: npm run add-place -- <node|way|relation>/<id> --category <category>',
      '',
      'Example:',
      '  npm run add-place -- way/408149338 --category academic',
      '',
      `Categories: ${categories}`,
    ].join('\n'),
  );
}

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        category: { type: 'string', short: 'c' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    fail((error as Error).message);
  }

  if (parsed.values.help) {
    printUsage();
    return;
  }

  const rawRef = parsed.positionals[0];
  const category = parsed.values.category;
  if (!rawRef || parsed.positionals.length > 1 || !category) {
    printUsage();
    process.exit(1);
  }

  if (!isCategory(category)) {
    const allowed = Object.keys(CATEGORIES).join(', ');
    fail(`Unknown category "${category}". Must be one of: ${allowed}.`);
  }

  let ref;
  try {
    ref = parseOsmRef(rawRef);
  } catch (error) {
    fail((error as Error).message);
  }

  const existingText = readFileSync(PLACES_FILE, 'utf8');
  const collection = JSON.parse(existingText) as PlaceCollection;

  const duplicateOsm = collection.features.find((f) => f.properties.osm === ref.canonical);
  if (duplicateOsm) {
    fail(
      `A place with osm "${ref.canonical}" is already in data/places.geojson (id: "${duplicateOsm.properties.id}", name: "${duplicateOsm.properties.name}").`,
    );
  }

  const url = osmApiUrl(ref);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
    });
  } catch (error) {
    fail(`Failed to reach OpenStreetMap API (${url}): ${(error as Error).message}`);
  }

  if (!response.ok) {
    fail(`OpenStreetMap API returned HTTP ${response.status} ${response.statusText} for ${ref.canonical}.`);
  }

  let apiData: OsmApiResponse;
  try {
    const text = await response.text();
    apiData = parseOsmApiResponse(text, ref);
  } catch (error) {
    fail((error as Error).message);
  }
  let place;
  try {
    place = placeFromOsmResponse(ref, category, apiData);
  } catch (error) {
    fail((error as Error).message);
  }

  const duplicateId = collection.features.find((f) => f.properties.id === place.properties.id);
  if (duplicateId) {
    fail(
      `A place with id "${place.properties.id}" is already in data/places.geojson (name: "${duplicateId.properties.name}").`,
    );
  }

  const updated: PlaceCollection = {
    type: 'FeatureCollection',
    features: [...collection.features, place],
  };

  const errors = validatePlaces(updated);
  if (errors.length > 0) {
    console.error(`Refusing to update data/places.geojson (${errors.length} validation problem(s)):`);
    for (const message of errors) console.error(`  - ${message}`);
    process.exit(1);
  }

  writeFileSync(PLACES_FILE, formatPlaces(updated), 'utf8');

  console.log('Added place to data/places.geojson:');
  console.log(`  id:       ${place.properties.id}`);
  console.log(`  name:     ${place.properties.name}`);
  console.log(`  category: ${place.properties.category}`);
  console.log(`  osm:      ${place.properties.osm}`);
  console.log(`  coords:   [${place.geometry.coordinates.join(', ')}]`);
  console.log('');
  console.log('Note: "id" and "name" are starting points from OpenStreetMap — please check and edit them if needed.');
}

await main();
