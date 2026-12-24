import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distanceMeters, type LngLat } from '../src/campus.ts';
import {
  describeMapPlace,
  describeNearby,
  directionBetween,
  nearestPlace,
  nearbyPlaces,
  roundDistance,
} from '../src/nearby.ts';
import type { Place } from '../src/places.ts';

const CENTRE: LngLat = [77.8962, 29.8664];
const METERS_PER_DEGREE = 111_320;

/** The point `north` metres north and `east` metres east of the centre. */
function offset(north: number, east: number): LngLat {
  const lat = CENTRE[1] + north / METERS_PER_DEGREE;
  const midLatitude = ((CENTRE[1] + lat) / 2) * Math.PI / 180;
  const lng = CENTRE[0] + east / (METERS_PER_DEGREE * Math.cos(midLatitude));
  return [lng, lat];
}

function place(id: string, coordinates: LngLat, name = id): Place {
  return {
    type: 'Feature',
    properties: { id, name, category: 'academic' },
    geometry: { type: 'Point', coordinates },
  };
}

const here = place('here', CENTRE);

function names(list: ReturnType<typeof nearbyPlaces>): string[] {
  return list.map(({ place }) => place.properties.name);
}

test('distance is the same as distanceMeters', () => {
  const other = place('other', offset(-120, 0));
  const [nearby] = nearbyPlaces(here, [here, other]);
  assert.equal(nearby!.meters, distanceMeters(CENTRE, other.geometry.coordinates));
  assert.ok(Math.abs(nearby!.meters - 120) < 0.5);
});

test('rounds to the nearest 10 m and never says 0 m', () => {
  assert.equal(roundDistance(114.9), 110);
  assert.equal(roundDistance(115), 120);
  assert.equal(roundDistance(296), 300);
  assert.equal(roundDistance(4), 10);
  assert.equal(roundDistance(0), 10);
});

test('gives one of eight directions', () => {
  const cases: [LngLat, string][] = [
    [offset(100, 0), 'north'],
    [offset(100, 100), 'north-east'],
    [offset(0, 100), 'east'],
    [offset(-100, 100), 'south-east'],
    [offset(-100, 0), 'south'],
    [offset(-100, -100), 'south-west'],
    [offset(0, -100), 'west'],
    [offset(100, -100), 'north-west'],
    // 20° east of north is still north, 30° is north-east.
    [offset(100, 100 * Math.tan(20 * Math.PI / 180)), 'north'],
    [offset(100, 100 * Math.tan(30 * Math.PI / 180)), 'north-east'],
  ];
  for (const [point, direction] of cases) {
    assert.equal(directionBetween(CENTRE, point), direction);
  }
});

test('describes a place like "about 120 m south"', () => {
  const [nearby] = nearbyPlaces(here, [place('post-office', offset(-118, 2), 'Post Office')]);
  assert.equal(describeNearby(nearby!), 'about 120 m south');
});

test('lists up to three places within 300 m, nearest first, without the place itself', () => {
  const places = [
    here,
    place('d', offset(0, 250)),
    place('a', offset(50, 0)),
    place('far', offset(0, -301)),
    place('c', offset(-200, 0)),
    place('b', offset(0, -100)),
  ];

  assert.deepEqual(names(nearbyPlaces(here, places)), ['a', 'b', 'c']);
  assert.deepEqual(names(nearbyPlaces(here, places, { limit: 10 })), ['a', 'b', 'c', 'd']);
});

test('places at the same distance are always in the same order', () => {
  const places = [
    place('z-id', offset(0, 100), 'Same name'),
    place('south', offset(-100, 0), 'Bravo'),
    place('a-id', offset(0, -100), 'Same name'),
    place('north', offset(100, 0), 'Alpha'),
  ];
  const expected = ['north', 'south', 'a-id'];

  assert.deepEqual(nearbyPlaces(here, places).map(({ place }) => place.properties.id), expected);
  assert.deepEqual(
    nearbyPlaces(here, [...places].reverse()).map(({ place }) => place.properties.id),
    expected,
  );
});

test('nothing in range gives an empty list', () => {
  assert.deepEqual(nearbyPlaces(here, [here]), []);
  assert.deepEqual(nearbyPlaces(here, [here, place('far', offset(400, 0))]), []);
});
test('finds the nearest place to the map centre', () => {
  const places = [
    place('far', offset(80, 0)),
    place('nearest', offset(0, 20)),
    place('middle', offset(0, -50)),
  ];

  const result = nearestPlace(CENTRE, places);

  assert.equal(result?.place.properties.id, 'nearest');
  assert.ok(Math.abs(result!.meters - 20) < 0.5);
  assert.equal(result?.direction, 'east');
});

test('does not pick a place outside the allowed radius', () => {
  const result = nearestPlace(CENTRE, [
    place('far', offset(101, 0)),
  ]);

  assert.equal(result, undefined);
});

test('uses deterministic ordering for equally distant places', () => {
  const places = [
    place('z', offset(0, 50), 'Same name'),
    place('a', offset(0, -50), 'Same name'),
  ];

  assert.equal(nearestPlace(CENTRE, places)?.place.properties.id, 'a');
});

test('describes the picked place with its name, distance and direction', () => {
  const result = nearestPlace(CENTRE, [
    place('library', offset(30, 0), 'Central Library'),
  ]);

  assert.equal(
    describeMapPlace(result!),
    'Central Library, 30 m north',
  );
});

test('returns undefined when there are no places', () => {
  assert.equal(nearestPlace(CENTRE, []), undefined);
});