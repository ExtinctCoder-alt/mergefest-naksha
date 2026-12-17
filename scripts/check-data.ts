// Checks data/places.geojson, retired place IDs and data/events.json. Run with `npm run check-data`.
// With --fix it also rewrites places.geojson in its standard layout (`npm run fix-data`).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { checkEvents } from '../src/events.ts';
import { checkPlaceIdHistory, validateRetiredPlaceIds, type RetiredPlaceIds } from '../src/place-ids.ts';
import { formatPlaces, validatePlaces, type PlaceCollection } from '../src/places.ts';

const root = new URL('../', import.meta.url);
const placesPath = 'data/places.geojson';
const retiredPath = 'data/retired-place-ids.json';
const file = new URL(placesPath, root);
const { values: { base, fix } } = parseArgs({ options: { base: { type: 'string' }, fix: { type: 'boolean' } } });
const text = readFileSync(file, 'utf8');

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.error(`${label} is not valid JSON: ${(error as Error).message}`);
    process.exit(1);
  }
}

function reportErrors(label: string, errors: string[]) {
  if (errors.length === 0) return;
  console.error(`${label} has ${errors.length} problem(s):`);
  for (const message of errors) console.error(`  - ${message}`);
  process.exit(1);
}

function placeIds(collection: PlaceCollection) {
  return new Set(collection.features.map((place) => place.properties.id));
}

function git(...args: string[]) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const data = parseJson(text, placesPath);
reportErrors(placesPath, validatePlaces(data));
const collection = data as PlaceCollection;
const active = placeIds(collection);
const retired = parseJson(readFileSync(new URL(retiredPath, root), 'utf8'), retiredPath);
reportErrors(retiredPath, validateRetiredPlaceIds(retired, active));

if (base !== undefined) {
  try {
    const commit = git('rev-parse', '--verify', '--end-of-options', `${base}^{commit}`).trim();
    const previousPlaces = parseJson(git('show', `${commit}:${placesPath}`), `${base}:${placesPath}`) as PlaceCollection;
    const previousRetired = git('ls-tree', '--name-only', commit, '--', retiredPath)
      ? parseJson(git('show', `${commit}:${retiredPath}`), `${base}:${retiredPath}`) as RetiredPlaceIds
      : {};
    reportErrors('Place id history', checkPlaceIdHistory(placeIds(previousPlaces), previousRetired, active, retired as RetiredPlaceIds));
  } catch (error) {
    console.error(`Could not compare place ids with ${base}: ${(error as Error).message}`);
    process.exit(1);
  }
}

const formatted = formatPlaces(collection);
if (formatted !== text) {
  if (fix) {
    writeFileSync(file, formatted);
    console.log('Rewrote data/places.geojson in the standard layout.');
  } else {
    console.error('data/places.geojson is valid but not in the standard layout (places must be sorted by id). Run `npm run fix-data` and commit the result.');
    process.exit(1);
  }
}

const count = collection.features.length;
console.log(`data/places.geojson is fine: ${count} places.`);

const eventsPath = 'data/events.json';
const events = parseJson(readFileSync(new URL(eventsPath, root), 'utf8'), eventsPath);
reportErrors(eventsPath, checkEvents(events, active));
console.log(`data/events.json is fine: ${(events as unknown[]).length} events.`);
