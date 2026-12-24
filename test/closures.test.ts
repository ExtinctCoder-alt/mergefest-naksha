import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  checkClosures,
  closedDuring,
  closedHeading,
  closedNote,
  closureRows,
  closuresOnDay,
  isClosedAt,
  venueClosedNote,
  venueClosedWarnings,
  type Closure,
  type RoadClosure,
} from '../src/closures.ts';
import { eventsOnDay, eventsToShow, groupByPlace, nextChange, type CampusEvent } from '../src/events.ts';
import { displayPlaceName } from '../src/i18n.ts';
import { roadFeatures } from '../src/closed-roads.ts';
import { isInsideCampus, type LngLat } from '../src/campus.ts';
import type { Place } from '../src/places.ts';
import { resolveTodayList } from '../src/today-list.ts';

const at = (iso: string) => Date.parse(iso);
const IDS = new Set(['main-gate', 'century-gate']);

// Made-up closures: the issue asks for no real ones. They have no id, as in closures.json.
const gate = {
  title: 'Made-up gate closure',
  place: 'main-gate',
  start: '2026-12-20T08:00+05:30',
  end: '2026-12-20T20:00+05:30',
  reason: 'Made-up reason',
} satisfies Closure;
const fest = {
  title: 'Made-up fest closure',
  place: 'century-gate',
  start: '2026-12-19T08:00+05:30',
  end: '2026-12-21T18:00+05:30',
  reason: 'Made-up fest',
  url: 'https://example.com/notice',
} satisfies Closure;

function place(id: string, name: string, name_hi?: string): Place {
  return {
    type: 'Feature',
    properties: { id, name, ...(name_hi ? { name_hi } : {}), category: 'landmark' },
    geometry: { type: 'Point', coordinates: [77.89, 29.866] },
  };
}
const PLACES = [place('main-gate', 'Main Gate'), place('century-gate', 'Century Gate', 'शताब्दी द्वार')];

test('the real closures file is valid', () => {
  const closures = JSON.parse(readFileSync(new URL('../data/closures.json', import.meta.url), 'utf8')) as unknown;
  assert.deepEqual(checkClosures(closures, IDS), []);
});

test('accepts a good list, with or without a link', () => {
  assert.deepEqual(checkClosures([gate, fest], IDS), []);
  assert.deepEqual(checkClosures([], IDS), []);
});

test('rejects what is not a list, and items that are not objects', () => {
  assert.equal(checkClosures({}, IDS).length, 1);
  assert.match(checkClosures(['gate'], IDS)[0]!, /Closure 1: must be an object/);
});

test('a reason is required', () => {
  assert.deepEqual(checkClosures([{ ...gate, reason: ' ' }], IDS), ['Closure 1: "reason" is missing.']);
  const { reason: _reason, ...noReason } = gate;
  assert.deepEqual(checkClosures([noReason], IDS), ['Closure 1: "reason" is missing.']);
});

test('says which closure is wrong and why', () => {
  const errors = checkClosures(
    [gate, { ...gate, place: 'nowhere' }, { ...gate, start: '2026-02-30T08:00+05:30' }, { ...gate, end: gate.start }, { ...gate, url: 'http://example.com' }, { ...gate, colour: 'red' }],
    IDS,
  );
  assert.equal(errors.length, 5);
  assert.match(errors[0]!, /Closure 2: "place" must be the id of a place/);
  assert.match(errors[1]!, /Closure 3: "start" must be a real date/);
  assert.match(errors[2]!, /Closure 4: "end" must be after "start"/);
  assert.match(errors[3]!, /Closure 5: "url" must be a link that starts with https/);
  assert.match(errors[4]!, /Closure 6: unknown property "colour"/);
});

test('shows closures with the same rules as events: now, later today, several days and ended', () => {
  const evening = { ...gate, title: 'Later', start: '2026-12-20T18:00+05:30', end: '2026-12-20T22:00+05:30' };
  const done = { ...gate, title: 'Done', start: '2026-12-20T06:00+05:30', end: '2026-12-20T07:00+05:30' };
  const shown = eventsToShow([evening, fest, gate, done], at('2026-12-20T12:00+05:30'));
  assert.deepEqual(shown.map((closure) => closure.title), [fest.title, gate.title, 'Later']);
  assert.equal(shown[0]!.reason, 'Made-up fest');
  assert.deepEqual(eventsOnDay([gate, fest], '2026-12-21').map((closure) => closure.title), [fest.title]);
  assert.deepEqual(eventsOnDay([gate, fest], '2026-12-22'), []);
});

test('a gate with no opening hours is still closed, found by its place id', () => {
  const byPlace = groupByPlace(eventsToShow([gate, fest], at('2026-12-20T12:00+05:30')));
  assert.equal(byPlace.get('main-gate')![0]!.reason, 'Made-up reason');
  assert.equal(byPlace.has('central-library'), false);
});

test('the map next updates when a closure starts or ends', () => {
  assert.equal(nextChange([gate], at('2026-12-20T07:00+05:30')), at('2026-12-20T08:00+05:30'));
  assert.equal(nextChange([gate], at('2026-12-20T12:00+05:30')), at('2026-12-20T20:00+05:30'));
});

test('the note says until when, or from when before it starts', () => {
  assert.equal(closedNote(gate, at('2026-12-20T12:00+05:30')), 'Closed until 8:00 pm');
  assert.equal(closedNote(fest, at('2026-12-20T12:00+05:30')), 'Closed until Mon, 21 Dec, 6:00 pm');
  assert.equal(closedNote(gate, at('2026-12-20T06:00+05:30')), 'Closed from 8:00 am');
  assert.equal(closedNote(fest, at('2026-12-18T12:00+05:30')), 'Closed from Sat, 19 Dec, 8:00 am');
});

test('previewing another day shows the whole time', () => {
  assert.equal(closedNote(gate, null), 'Closed 8:00 am – 8:00 pm');
  assert.equal(closedNote(fest, null), 'Closed Sat, 19 Dec, 8:00 am – Mon, 21 Dec, 6:00 pm');
});

test('the list heading says which day it shows', () => {
  assert.equal(closedHeading(null), 'Closed today');
  assert.equal(closedHeading('2026-12-21'), 'Closed Mon, 21 Dec');
});

test('rows give the place name and the note, and keep a closure whose place is gone', () => {
  const [row, gone] = closureRows([gate, { ...gate, place: 'old-gate' }], PLACES, at('2026-12-20T12:00+05:30'));
  assert.deepEqual([row!.title, row!.placeName, row!.time, row!.onNow], [gate.title, 'Main Gate', 'Closed until 8:00 pm', false]);
  assert.equal(gone!.placeName, undefined);
});

test('closureRows uses getPlaceName and falls back to English when name_hi is absent', () => {
  const [centuryRow, mainRow] = closureRows([fest, gate], PLACES, at('2026-12-20T12:00+05:30'), (p) => displayPlaceName(p, 'hi'));
  assert.equal(centuryRow!.placeName, 'शताब्दी द्वार');
  assert.equal(mainRow!.placeName, 'Main Gate');
});


test('a place is closed only while a closure is on, so not before it starts or after it ends', () => {
  assert.equal(isClosedAt([gate], at('2026-12-20T07:59+05:30')), false);
  assert.equal(isClosedAt([gate], at('2026-12-20T08:00+05:30')), true);
  assert.equal(isClosedAt([gate, fest], at('2026-12-20T20:00+05:30')), true);
  assert.equal(isClosedAt([gate], at('2026-12-20T20:00+05:30')), false);
  assert.equal(isClosedAt([], at('2026-12-20T12:00+05:30')), false);
});

const stretch: RoadClosure = {
  title: 'Thomson Marg, first bend',
  line: [[77.8934776, 29.8659968], [77.8943896, 29.8659352]],
  start: '2026-12-20T23:30+05:30',
  end: '2026-12-21T01:00+05:30',
  reason: 'Example resurfacing',
};

test('a closure targets either a named place or an ordered line of campus points', () => {
  assert.deepEqual(checkClosures([gate, stretch], IDS), []);
  const { line, ...notice } = stretch;
  for (const invalid of [notice, { ...stretch, place: 'main-gate' }]) {
    assert.match(checkClosures([invalid], IDS)[0]!, /exactly one/);
  }
  for (const invalid of [null, [], [line[0]], [line[0], line[0]], [null, line[1]], [[1, 2, 3], line[1]],
    [[NaN, 29.866], line[1]], [[1e308, 29.866], line[1]], [[29.866, 77.89], line[1]], [line[0], [77.85, 29.866]]]) {
    assert.match(checkClosures([{ ...notice, line: invalid }], IDS)[0]!, /"line"/);
  }
});

test('two on-campus points can cross a corner outside the actual boundary', () => {
  const line: LngLat[] = [[77.8905, 29.8686], [77.8921, 29.8686]];
  assert.ok(line.every(isInsideCampus));
  assert.match(checkClosures([{ ...stretch, line }], IDS)[0]!, /segment 1 leaves campus/);
});

test('road notices span both dates until the exclusive end, without closing a place', () => {
  const second = { ...stretch, end: '2026-12-21T00:00+05:30', reason: 'Example parade' };
  assert.deepEqual(closuresOnDay([stretch, second], '2026-12-20'), [second, stretch]);
  assert.deepEqual(closuresOnDay([stretch, second], '2026-12-21'), [stretch]);
  assert.deepEqual(eventsToShow([stretch, second], at(second.end)), [stretch]);
  assert.deepEqual(eventsToShow([stretch], at(stretch.end)), []);
  const mixed: Closure[] = [stretch, gate, second];
  assert.deepEqual([...groupByPlace(mixed)], [['main-gate', [gate]]]);
  let selected: RoadClosure | undefined;
  const rows = closureRows(mixed, PLACES, null, undefined, road => { selected = road; });
  rows[2]!.choose!();
  assert.equal(selected, second);
  assert.equal(rows[1]!.choose, undefined);
});

test('draw only the supplied stretch and its two ends, preserving bends and selection', () => {
  const longer: RoadClosure = { ...stretch, line: [...stretch.line, [77.8944214, 29.8655362]] };
  const { features } = roadFeatures([stretch, longer], longer);
  assert.deepEqual(features.map(f => f.geometry), [
    { type: 'MultiLineString', coordinates: [stretch.line] },
    { type: 'MultiPoint', coordinates: stretch.line },
    { type: 'MultiLineString', coordinates: [longer.line] },
    { type: 'MultiPoint', coordinates: [longer.line[0], longer.line[2]] },
  ]);
  assert.deepEqual(features.map(f => f.properties?.selected), [false, false, true, true]);
});

test('resolving the closed list prefers previewTime over previewDay and live time', () => {
  const liveNow = at('2026-12-18T12:00+05:30');
  const activeAt = at('2026-12-20T12:00+05:30');
  const upcomingAt = at('2026-12-20T06:00+05:30');
  const endedAt = at('2026-12-20T21:00+05:30');

  const active = resolveTodayList([gate], null, activeAt, liveNow);
  assert.deepEqual(active.shown, [gate]);
  assert.equal(active.headingDay, '2026-12-20');
  assert.equal(active.noteNow, activeAt);
  assert.equal(active.isLive, false);
  assert.equal(closedHeading(active.headingDay), 'Closed Sun, 20 Dec');
  assert.equal(closureRows(active.shown, PLACES, active.noteNow)[0]!.time, 'Closed until 8:00 pm');

  const upcoming = resolveTodayList([gate], null, upcomingAt, liveNow);
  assert.deepEqual(upcoming.shown, [gate]);
  assert.equal(upcoming.headingDay, '2026-12-20');
  assert.equal(upcoming.noteNow, upcomingAt);
  assert.equal(upcoming.isLive, false);
  assert.equal(closureRows(upcoming.shown, PLACES, upcoming.noteNow)[0]!.time, 'Closed from 8:00 am');
  assert.equal(isClosedAt([gate], upcomingAt), false);

  const ended = resolveTodayList([gate], null, endedAt, liveNow);
  assert.deepEqual(ended.shown, []);
  assert.equal(ended.isLive, false);

  // Combined previewDay + previewTime: previewTime wins in both directions.
  const timeHidesDate = resolveTodayList([gate], '2026-12-20', at('2026-12-21T12:00+05:30'), liveNow);
  assert.deepEqual(timeHidesDate.shown, []);
  assert.equal(timeHidesDate.headingDay, '2026-12-21');
  assert.equal(timeHidesDate.isLive, false);

  const timeOverridesDate = resolveTodayList([gate], '2026-12-21', activeAt, liveNow);
  assert.deepEqual(timeOverridesDate.shown, [gate]);
  assert.equal(timeOverridesDate.headingDay, '2026-12-20');
  assert.equal(timeOverridesDate.noteNow, activeAt);
  assert.equal(timeOverridesDate.isLive, false);

  // Standalone previewDay keeps full-day wording and pauses live refresh.
  const dayOnly = resolveTodayList([gate], '2026-12-20', null, liveNow);
  assert.deepEqual(dayOnly.shown, [gate]);
  assert.equal(dayOnly.headingDay, '2026-12-20');
  assert.equal(dayOnly.noteNow, null);
  assert.equal(dayOnly.isLive, false);
  assert.equal(closureRows(dayOnly.shown, PLACES, dayOnly.noteNow)[0]!.time, 'Closed 8:00 am – 8:00 pm');

  // Live mode uses liveNow and keeps auto-refresh enabled.
  const live = resolveTodayList([gate], null, null, at('2026-12-20T12:00+05:30'));
  assert.deepEqual(live.shown, [gate]);
  assert.equal(live.headingDay, null);
  assert.equal(live.noteNow, at('2026-12-20T12:00+05:30'));
  assert.equal(live.isLive, true);
  assert.equal(closedHeading(live.headingDay), 'Closed today');
});

const time = (day: number, clock: string) => `2026-12-${day}T${clock}+05:30`;
const workshop = (start: string, end: string): CampusEvent => ({ id: 'workshop', title: 'Made-up workshop', place: 'main-gate', start, end });
const closed = (start: string, end: string, title = 'Repairs') => ({ ...gate, title, start, end });
const afternoon = workshop(time(26, '15:00'), time(26, '18:00'));

test('a closure that only touches an event, or is at another place, does not affect it', () => {
  for (const closure of [
    closed(time(26, '12:00'), time(26, '15:00')),
    closed(time(26, '18:00'), time(26, '20:00')),
    { ...closed(time(23, '08:00'), time(27, '20:00')), place: 'century-gate' },
  ]) {
    assert.deepEqual(closedDuring(afternoon, [closure]), []);
    assert.equal(venueClosedNote(afternoon, [closure]), undefined);
  }
});

test('the note says until when a venue is closed for the whole event', () => {
  assert.equal(
    venueClosedNote(afternoon, [closed(time(23, '08:00'), time(27, '20:00'))]),
    'Venue closed until Sun, 27 Dec, 8:00 pm. Check with the organisers.',
  );
  assert.equal(venueClosedNote(afternoon, [closed(afternoon.start, afternoon.end)]), 'Venue closed until 6:00 pm. Check with the organisers.');
});

test('the note says which part of an event is affected', () => {
  const note = (start: string, end: string) => venueClosedNote(afternoon, [closed(start, end)]);
  assert.equal(note(time(26, '12:00'), time(26, '16:00')), 'Venue closed for part of this event: 3:00 pm – 4:00 pm. Check with the organisers.');
  assert.equal(note(time(26, '17:30'), time(28, '16:00')), 'Venue closed for part of this event: 5:30 pm – 6:00 pm. Check with the organisers.');
  assert.equal(note(time(26, '16:00'), time(26, '17:00')), 'Venue closed for part of this event: 4:00 pm – 5:00 pm. Check with the organisers.');
});

test('an event can overlap two closures', () => {
  const morning = closed(time(26, '09:00'), time(26, '15:30'), 'Painting');
  const evening = closed(time(26, '17:00'), time(26, '21:00'), 'Fumigation');
  assert.equal(
    venueClosedNote(afternoon, [evening, morning]),
    'Venue closed for part of this event: 3:00 pm – 3:30 pm and 5:00 pm – 6:00 pm. Check with the organisers.',
  );
  // One that follows on, or is inside the other, leaves no gap.
  const rest = closed(time(26, '15:30'), time(26, '21:00'), 'Fumigation');
  const inside = closed(time(26, '10:00'), time(26, '11:00'), 'Drill');
  assert.equal(venueClosedNote(afternoon, [rest, inside, morning]), 'Venue closed until 9:00 pm. Check with the organisers.');
});

test('events past midnight or over several days say which part', () => {
  const night = workshop(time(26, '23:00'), time(27, '02:00'));
  assert.equal(
    venueClosedNote(night, [closed(time(27, '00:00'), time(27, '08:00'))]),
    'Venue closed for part of this event: 12:00 am – 2:00 am. Check with the organisers.',
  );
  assert.equal(venueClosedNote(night, [closed(time(26, '20:00'), time(27, '08:00'))]), 'Venue closed until Sun, 27 Dec, 8:00 am. Check with the organisers.');
  assert.equal(
    venueClosedNote(workshop(time(25, '09:00'), time(28, '18:00')), [closed(time(26, '10:00'), time(26, '12:00'))]),
    'Venue closed for part of this event: Sat, 26 Dec, 10:00 am – 12:00 pm. Check with the organisers.',
  );
});

test('check-data names each event and the closures it clashes with', () => {
  const morning = closed(time(26, '09:00'), time(26, '15:30'), 'Painting');
  const before = closed(time(26, '07:00'), time(26, '09:00'), 'Drill');
  assert.deepEqual(venueClosedWarnings([afternoon, workshop(time(28, '15:00'), time(28, '16:00'))], [before, morning]), [
    'Event "Made-up workshop" (Sat, 26 Dec, 3:00 pm – 6:00 pm) is at main-gate during the closure "Painting" (Sat, 26 Dec, 9:00 am – 3:30 pm).',
  ]);
  assert.deepEqual(venueClosedWarnings([afternoon], []), []);
});
