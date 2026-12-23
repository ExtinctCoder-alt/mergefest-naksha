import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Place, PlaceCollection } from '../src/places.ts';
import { findPlaces } from '../src/search.ts';

const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
const { features } = JSON.parse(text) as PlaceCollection;
const ids = (query: string) => findPlaces(features, query).map((place) => place.properties.id);

test('finds the campus nicknames, ignoring case, dots and spaces', () => {
  const examples = [
    [' m.B. ', 'main-building'],
    ['L H C', 'lecture-hall-complex'],
    ['New LHC', 'apj-abdul-kalam-block'],
    ['APJ Block', 'apj-abdul-kalam-block'],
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

test('finds categories by normalized terms without expanding short queries or typos', () => {
  const bhawans = features.filter((p) => p.properties.category === 'bhawan').map((p) => p.properties.id);
  assert.deepEqual(ids('hostel'), bhawans);
  assert.deepEqual(ids('H. O S'), [...ids('hospital'), ...bhawans]);
  assert.equal(ids('hospital')[0], 'institute-hospital');
  assert.deepEqual(ids('sports'), ['lbs-stadium', 'major-dhyan-chand-stadium', 'swimming-pool']);
  assert.deepEqual(ids('s. p'), []);
  assert.deepEqual(ids('hostle'), []);
});

test('ranks exact and prefix matches before shared keywords, returning each place once', () => {
  function example(name: string, aliases: string[] = []): Place {
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [77.896, 29.865] },
      properties: { id: name.toLowerCase(), name, category: 'academic', aliases, keywords: ['Art room', 'arts'] },
    };
  }
  const places = [example('Studio'), example('Gallery'), example('Artisan'), example('Centre', ['ART'])];
  const names = (query: string) => findPlaces(places, query).map((p) => p.properties.name);
  assert.deepEqual(names('a.r'), ['Artisan', 'Centre']);
  assert.deepEqual(names('ART'), ['Centre', 'Artisan', 'Studio', 'Gallery']);
  assert.deepEqual(names('A.rt r'), ['Studio', 'Gallery', 'Artisan', 'Centre']);
});

test('finds the right place first after a small typo', () => {
  for (const [query, id] of [
    ['libary', 'central-library'],
    ['convocaton', 'convocation-hall'],
    ['rajender', 'rajendra-bhawan'],
    ['jawahr', 'jawahar-bhawan'],
    ['swiming pool', 'swimming-pool'],
    ['mathmatics', 'mathematics'],
    // Swapped letters, two typos in a long word, and a word that isn't finished yet.
    ['hosptial', 'institute-hospital'],
    ['archetectur', 'architecture-and-planning'],
    ['metalurgcal', 'metallurgical-and-materials-engineering'],
    ['convoact', 'convocation-hall'],
  ] as const) {
    assert.equal(ids(query)[0], id, query);
  }
});

test('ignores the order of the words, words left out and filler words', () => {
  for (const [query, id] of [
    ['civil department', 'civil-engineering'],
    ['lecture complex', 'lecture-hall-complex'],
    ['hall lecture new', 'apj-abdul-kalam-block'],
    ['the library', 'central-library'],
    ['hostel rajendra', 'rajendra-bhawan'],
  ] as const) {
    assert.equal(ids(query)[0], id, query);
  }
  // Every word has to match.
  assert.deepEqual(ids('civil hospital'), []);
});

test('knows common short forms and other spellings', () => {
  for (const [query, id] of [
    ['dept of civil', 'civil-engineering'],
    ['Dept. of Physics', 'physics'],
    ['mechanical engg', 'mechanical-engineering'],
    ['mgmt studies', 'management-studies'],
    ['student activity center', 'student-activity-centre'],
    ['bhavan rajendra', 'rajendra-bhawan'],
  ] as const) {
    assert.equal(ids(query)[0], id, query);
  }
  assert.deepEqual(ids('dept').toSorted(), ids('department').toSorted());
});

test('looks for typos only when nothing matches as spelled', () => {
  const place = (name: string): Place => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [77.896, 29.865] },
    properties: { id: name.toLowerCase(), name, category: 'academic' },
  });
  const names = (places: Place[], query: string) => findPlaces(places, query).map((p) => p.properties.name);
  const places = [place('Marina Hall'), place('Marine Hall Annex'), place('Marine Hall')];
  assert.deepEqual(names(places, 'marina'), ['Marina Hall']);
  assert.deepEqual(names(places, 'hall marina'), ['Marina Hall']);
  // The fewest typos win, and then the name with the fewest other words.
  assert.deepEqual(names(places, 'marinne'), ['Marine Hall', 'Marine Hall Annex']);
});

test('finds nothing for short typos and for places that are not on the map', () => {
  for (const query of [
    'xy', 'cv', 'lbi', 'mbb', 'azda', 's p', 'of the', '...',
    'airport', 'airport department', 'departure', 'railway station', 'metro', 'cinema', 'hotel', 'police', 'mango',
  ]) {
    assert.deepEqual(ids(query), [], query);
  }
});
