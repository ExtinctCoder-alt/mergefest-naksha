import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearedPlaceUrl, formatPlaceHash, parsePlaceId } from '../src/place-link.ts';

test('parsePlaceId extracts a place id from a URL hash', () => {
  assert.equal(parsePlaceId('#central-library'), 'central-library');
  assert.equal(parsePlaceId('central-library'), 'central-library');
  assert.equal(parsePlaceId('#  main-building  '), 'main-building');
  assert.equal(parsePlaceId('#central%2Dlibrary'), 'central-library');
});

test('parsePlaceId returns undefined for empty or malformed hashes', () => {
  assert.equal(parsePlaceId(''), undefined);
  assert.equal(parsePlaceId('#'), undefined);
  assert.equal(parsePlaceId('#   '), undefined);
  assert.equal(parsePlaceId('#%E0%A4%A'), undefined);
});

test('formatPlaceHash builds a hash for a place id', () => {
  assert.equal(formatPlaceHash('central-library'), '#central-library');
});

test('clearedPlaceUrl preserves pathname and search on root and PR preview paths', () => {
  assert.equal(clearedPlaceUrl({ pathname: '/iitr-campus-map/', search: '' }), '/iitr-campus-map/');
  assert.equal(
    clearedPlaceUrl({ pathname: '/mergefest-naksha/pr-75/', search: '?dark=1' }),
    '/mergefest-naksha/pr-75/?dark=1',
  );
});
