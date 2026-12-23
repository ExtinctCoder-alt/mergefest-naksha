import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  checkEvents,
  eventsOnDay,
  eventsToShow,
  formatDay,
  formatEventTime,
  formatTime,
  groupByPlace,
  istDay,
  nextChange,
  nextEventDay,
  previewDayFrom,
  type CampusEvent,
} from '../src/events.ts';
import type { PlaceCollection } from '../src/places.ts';

// Every test passes its own `now`, so none of them depend on the real clock.
const at = (iso: string) => Date.parse(iso);

// Made-up events: the issue asks for no real ones.
const quiz: CampusEvent = {
  id: 'quiz',
  title: 'Made-up quiz',
  place: 'central-library',
  start: '2026-12-20T18:00+05:30',
  end: '2026-12-20T20:00+05:30',
};
const lateShow: CampusEvent = {
  id: 'late-show',
  title: 'Made-up late show',
  place: 'convocation-hall',
  start: '2026-12-20T22:00+05:30',
  end: '2026-12-21T01:00+05:30',
};

test('the real events file is valid', () => {
  const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const places = read('../data/places.geojson') as PlaceCollection;
  const ids = new Set(places.features.map((place) => place.properties.id));
  assert.deepEqual(checkEvents(read('../data/events.json'), ids), []);
});

test('today is the day in Roorkee, not where the browser is', () => {
  assert.equal(istDay(at('2026-12-20T20:00Z')), '2026-12-21');
  assert.equal(istDay(at('2026-12-20T18:29Z')), '2026-12-20');
});

test('finished events are hidden and coming ones are shown, in time order', () => {
  assert.deepEqual(eventsToShow([lateShow, quiz], at('2026-12-20T19:00+05:30')), [quiz, lateShow]);
  assert.deepEqual(eventsToShow([quiz], at('2026-12-20T20:00+05:30')), []);
});

test('an event ending at 1 am belongs to the evening it started', () => {
  assert.deepEqual(eventsOnDay([lateShow], '2026-12-20'), [lateShow]);
  assert.deepEqual(eventsOnDay([lateShow], '2026-12-21'), []);
  assert.deepEqual(eventsToShow([lateShow], at('2026-12-21T00:30+05:30')), [lateShow]);
});

test('events at one place are sorted by time', () => {
  const early = { ...quiz, title: 'Early', start: '2026-12-20T09:00+05:30' };
  const byPlace = groupByPlace(eventsOnDay([quiz, early], '2026-12-20'));
  assert.deepEqual(byPlace.get('central-library')?.map((event) => event.title), ['Early', 'Made-up quiz']);
});

test('the map next updates at the next start, end or midnight', () => {
  assert.equal(nextChange([quiz], at('2026-12-20T10:00+05:30')), at(quiz.start));
  assert.equal(nextChange([quiz], at('2026-12-20T19:00+05:30')), at(quiz.end));
  assert.equal(nextChange([], at('2026-12-20T19:00+05:30')), at('2026-12-21T00:00+05:30'));
});

test('rejects bad events', () => {
  const places = new Set(['central-library']);
  assert.deepEqual(checkEvents([], places), []);
  assert.deepEqual(checkEvents([quiz], places), []);
  const errors = checkEvents(
    [
      { ...quiz, id: 'unknown-place', place: 'nowhere' },
      { ...quiz, id: 'bad-day', start: '2026-02-30T10:00+05:30' },
      { ...quiz, id: 'bad-end', end: '2026-12-20T17:00+05:30' },
      { ...quiz, id: 'bad-url', url: 'http://example.com' },
      { ...quiz, id: 'missing-offset', start: '2026-12-20T18:00' },
    ],
    places,
  );
  assert.equal(errors.length, 5);
  assert.match(errors[0]!, /^Event 1: "place"/);
  assert.match(errors[1]!, /^Event 2: "start" must be a real date/);
  assert.match(errors[2]!, /^Event 3: "end" must be after "start"/);
  assert.match(errors[3]!, /^Event 4: "url"/);
  assert.match(errors[4]!, /^Event 5: "start" must be a real date/);
  assert.equal(checkEvents({}, places).length, 1);
  assert.match(checkEvents([{ ...quiz, venue: 'LHC' }], places)[0]!, /unknown property "venue"/);
});

test('requires a valid ID and detects duplicate IDs across different events', () => {
  const places = new Set([quiz.place, lateShow.place]);
  const { id, ...missingId } = quiz;
  assert.match(checkEvents([missingId], places).join(), /"id" must/);
  assert.match(checkEvents([{ ...quiz, id: 'with a space' }], places).join(), /"id" must/);
  assert.match(checkEvents([quiz, { ...lateShow, id }], places).join(), /duplicate id "quiz"/);
});

test('previews a day from ?date= and formats it in Roorkee time', () => {
  assert.equal(previewDayFrom('?date=2026-12-20'), '2026-12-20');
  assert.equal(previewDayFrom('?date=2026-02-30'), null);
  assert.equal(previewDayFrom(''), null);
  assert.equal(formatDay('2026-12-20'), 'Sun, 20 Dec');
  assert.equal(formatTime('2026-12-20T18:00+05:30'), '6:00 pm');
});

test('shows dates for an event over several days', () => {
  assert.equal(formatEventTime(quiz), '6:00 pm – 8:00 pm');
  assert.equal(formatEventTime(quiz, true), 'Sun, 20 Dec, 6:00 pm – 8:00 pm');
  assert.equal(formatEventTime(lateShow), '10:00 pm – 1:00 am');
  assert.equal(formatEventTime(lateShow, true), 'Sun, 20 Dec, 10:00 pm – Mon, 21 Dec, 1:00 am');
  const fest = { ...quiz, start: '2026-12-19T09:00+05:30', end: '2026-12-21T18:00+05:30' };
  assert.equal(formatEventTime(fest), 'Sat, 19 Dec, 9:00 am – Mon, 21 Dec, 6:00 pm');
});

test('finds the next day in Roorkee with events following existing day rules', () => {
  const satMorning: CampusEvent = {
    id: 'sat-morning',
    title: 'Saturday workshop',
    place: 'central-library',
    start: '2026-12-19T10:00+05:30',
    end: '2026-12-19T12:00+05:30',
  };
  const satLate: CampusEvent = {
    id: 'sat-late',
    title: 'Saturday late film',
    place: 'convocation-hall',
    start: '2026-12-19T22:00+05:30',
    end: '2026-12-20T01:00+05:30',
  };
  const satUntilFiveAm: CampusEvent = {
    id: 'sat-five-am',
    title: 'Saturday jam',
    place: 'convocation-hall',
    start: '2026-12-19T22:00+05:30',
    end: '2026-12-20T05:00+05:30',
  };
  const satUntilSixAm: CampusEvent = {
    id: 'sat-six-am',
    title: 'Saturday hackathon',
    place: 'convocation-hall',
    start: '2026-12-19T22:00+05:30',
    end: '2026-12-20T06:00+05:30',
  };
  const monTalk: CampusEvent = {
    id: 'mon-talk',
    title: 'Monday talk',
    place: 'central-library',
    start: '2026-12-21T15:00+05:30',
    end: '2026-12-21T16:00+05:30',
  };
  const fest: CampusEvent = {
    id: 'fest',
    title: 'Three-day fest',
    place: 'convocation-hall',
    start: '2026-12-23T09:00+05:30',
    end: '2026-12-25T18:00+05:30',
  };

  // Schedule gap, multiple events on one day, and late-night ending at/before 5 am
  const schedule = [monTalk, satLate, satMorning, satUntilFiveAm];
  assert.equal(nextEventDay(schedule, '2026-12-16'), '2026-12-19');
  assert.equal(nextEventDay(schedule, '2026-12-19'), '2026-12-21');
  assert.equal(nextEventDay(schedule, '2026-12-21'), null);
  assert.equal(nextEventDay([], '2026-12-16'), null);

  // Overnight ending after 5 am counts on the next day
  assert.equal(nextEventDay([satUntilSixAm], '2026-12-19'), '2026-12-20');
  assert.equal(nextEventDay([satUntilSixAm], '2026-12-20'), null);

  // Multi-day event spans each included day
  assert.equal(nextEventDay([fest], '2026-12-21'), '2026-12-23');
  assert.equal(nextEventDay([fest], '2026-12-23'), '2026-12-24');
  assert.equal(nextEventDay([fest], '2026-12-24'), '2026-12-25');
  assert.equal(nextEventDay([fest], '2026-12-25'), null);
});
