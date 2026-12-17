import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { PlaceCollection } from '../src/places.ts';
import { findPlaces } from '../src/search.ts';

const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
const { features } = JSON.parse(text) as PlaceCollection;
const ids = (query: string) => findPlaces(features, query).map((place) => place.properties.id);

test('finds the campus nicknames, ignoring case, dots and spaces', () => {
  const examples = [
    [' m.B. ', 'main-building'],
    ['L H C', 'lecture-hall-complex'],
    ['mgcl', 'central-library'],
    ['sac', 'student-activity-centre'],
    ['mac', 'multi-activity-centre'],
    ['lbs', 'lbs-stadium'],
  ] as const;
  for (const [query, id] of examples) {
    assert.deepEqual(ids(query), [id]);
  }
});

test('matches a name from the start of any word', () => {
  assert.deepEqual(ids('thom'), ['main-building']);
  assert.deepEqual(ids('thomason build'), ['main-building']);
  assert.deepEqual(ids('postoffice'), ['post-office']);
  assert.deepEqual(ids('omason'), []);
});

test('skips empty and unmatched queries', () => {
  assert.deepEqual(ids(' . '), []);
  assert.deepEqual(ids('somewhere else'), []);
});
