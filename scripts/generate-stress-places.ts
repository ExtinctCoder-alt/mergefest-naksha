import { writeFileSync } from 'node:fs';
import { CAMPUS_BOUNDS } from '../src/campus.ts';
import { CATEGORIES, type Category } from '../src/categories.ts';
import { formatPlaces, validatePlaces, type Importance, type Place, type PlaceCollection } from '../src/places.ts';

const COUNT = 300;
const categories = Object.keys(CATEGORIES) as Category[];

const PREFIXES = [
  'Department of',
  'Centre for',
  'Block',
  'Lab',
  'Annex',
  'Bhawan Wing',
  'Canteen',
  'Workshop',
  'Studio',
  'Hall',
];

const SUBJECTS = [
  'Civil Engineering',
  'Mechanical Engineering',
  'Electrical Engineering',
  'Computer Science',
  'Architecture',
  'Hydrology',
  'Earthquake Studies',
  'Biotechnology',
  'Physics',
  'Chemistry',
  'Mathematics',
  'Management',
  'Water Resources',
  'Applied Science',
  'Design',
];

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(46_300);
const features: Place[] = [];

for (let i = 1; i <= COUNT; i++) {
  const category = categories[Math.floor(rng() * categories.length)]!;
  const prefix = PREFIXES[Math.floor(rng() * PREFIXES.length)]!;
  const subject = SUBJECTS[Math.floor(rng() * SUBJECTS.length)]!;
  const lng = CAMPUS_BOUNDS.west + rng() * (CAMPUS_BOUNDS.east - CAMPUS_BOUNDS.west);
  const lat = CAMPUS_BOUNDS.south + rng() * (CAMPUS_BOUNDS.north - CAMPUS_BOUNDS.south);
  const roll = rng();
  const importance: Importance = roll < 0.08 ? 1 : roll < 0.45 ? 2 : 3;

  features.push({
    type: 'Feature',
    properties: {
      id: `stress-place-${i}`,
      name: `${prefix} ${subject} ${i}`,
      category,
      importance,
    },
    geometry: {
      type: 'Point',
      coordinates: [lng, lat],
    },
  });
}

const collection: PlaceCollection = { type: 'FeatureCollection', features };
const errors = validatePlaces(collection);
if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}

writeFileSync(new URL('../data/stress-places.geojson', import.meta.url), formatPlaces(collection));
console.log(`Generated ${COUNT} stress places at data/stress-places.geojson`);
