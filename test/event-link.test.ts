import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pinFromHash } from '../src/dropped-pin.ts';
import { eventShareUrl, resolveEventLink } from '../src/event-link.ts';
import { eventsOnDay, type CampusEvent } from '../src/events.ts';
import { parsePlaceId } from '../src/place-link.ts';

const first: CampusEvent = {
  id: 'fictional-workshop-first',
  title: 'First workshop',
  place: 'central-library',
  start: '2026-12-20T16:00+05:30',
  end: '2026-12-20T17:00+05:30',
};
const second: CampusEvent = {
  ...first,
  id: 'fictional-workshop-second',
  title: 'Second workshop',
  start: '2026-12-20T18:00+05:30',
  end: '2026-12-20T19:00+05:30',
};
const preview = new URL('https://example.org/mergefest-naksha/pr-123/?date=2026-12-19#central-library');

test('links to distinct events at the same venue and day, retaining the PR preview path', () => {
  const schedule = [first, second];
  assert.deepEqual(eventsOnDay(schedule, '2026-12-19'), []);
  const links = schedule.map((event) => new URL(eventShareUrl(preview, event.id)));
  assert.equal(links[1]!.href, 'https://example.org/mergefest-naksha/pr-123/?date=2026-12-19#event=fictional-workshop-second');
  assert.notEqual(links[0]!.href, links[1]!.href);
  assert.deepEqual(links.map((url) => resolveEventLink(url.hash, schedule)?.event), schedule);
});

test('the same link resolves a corrected event or reports when its ID is gone', () => {
  const { hash } = new URL(eventShareUrl(preview, second.id));
  const corrected = { ...second, title: 'Revised workshop', start: '2026-12-20T18:30+05:30' };
  assert.deepEqual(resolveEventLink(hash, [first, corrected]), { event: corrected });
  assert.deepEqual(resolveEventLink(hash, [first]), { event: undefined });
  assert.deepEqual(resolveEventLink('#event=', [first]), { event: undefined });
});

test('event hashes are separate from existing place and pin links', () => {
  const hash = `#event=${first.id}`;
  assert.equal(parsePlaceId(hash), undefined);
  assert.equal(pinFromHash(hash), undefined);
  assert.equal(parsePlaceId('#central-library'), first.place);
  assert.ok('pin' in pinFromHash('#pin=CPM-235-JLKL')!);
  assert.equal(resolveEventLink('#central-library', [first]), undefined);
  assert.equal(resolveEventLink('#pin=3KM-FJ8-5KJ7', [first]), undefined);
});
