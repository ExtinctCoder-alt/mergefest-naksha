import assert from 'node:assert/strict';
import test from 'node:test';
import type { CampusEvent } from '../src/events.ts';
import { eventRows, eventsHeading } from '../src/events-today.ts';
import type { Place } from '../src/places.ts';

function place(id: string, name: string): Place {
  return {
    type: 'Feature',
    properties: { id, name, category: 'academic' },
    geometry: { type: 'Point', coordinates: [77.896, 29.866] },
  };
}

const PLACES = [place('central-library', 'Mahatma Gandhi Central Library'), place('main-building', 'Main Building')];

const talk: CampusEvent = {
  title: 'Guest talk',
  place: 'main-building',
  start: '2026-12-20T18:00:00+05:30',
  end: '2026-12-20T20:00:00+05:30',
};
const exhibition: CampusEvent = {
  title: 'Exhibition',
  place: 'central-library',
  start: '2026-12-19T09:00:00+05:30',
  end: '2026-12-21T18:00:00+05:30',
  url: 'https://example.com/exhibition',
};

test('gives each event its place name, time and link, in the order given', () => {
  const rows = eventRows([exhibition, talk], PLACES, null);
  assert.deepEqual(
    rows.map((row) => [row.title, row.placeName, row.time, row.url]),
    [
      ['Exhibition', 'Mahatma Gandhi Central Library', 'Sat, 19 Dec, 9:00 am – Mon, 21 Dec, 6:00 pm', 'https://example.com/exhibition'],
      ['Guest talk', 'Main Building', '6:00 pm – 8:00 pm', undefined],
    ],
  );
});

test('marks only the events on now, and nothing when previewing another day', () => {
  const during = Date.parse('2026-12-20T19:00:00+05:30');
  assert.deepEqual(eventRows([exhibition, talk], PLACES, during).map((row) => row.onNow), [true, true]);
  assert.deepEqual(eventRows([exhibition, talk], PLACES, Date.parse('2026-12-20T12:00:00+05:30')).map((row) => row.onNow), [true, false]);
  assert.deepEqual(eventRows([exhibition, talk], PLACES, null).map((row) => row.onNow), [false, false]);
});

test('keeps an event whose place is no longer on the map, without a name', () => {
  const [row] = eventRows([{ ...talk, place: 'old-place' }], PLACES, null);
  assert.equal(row!.placeName, undefined);
  assert.equal(row!.placeId, 'old-place');
});

test('the heading says which day it shows', () => {
  assert.equal(eventsHeading(null), "What's on today");
  assert.equal(eventsHeading('2026-12-20'), "What's on Sun, 20 Dec");
});
