import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeStatus } from '../src/place-status.ts';

const now = new Date('2026-12-24T12:00:00+05:30');
const closed = [{ id: 'c', place: 'x', title: 'Closed', start: '2026-12-24T00:00:00+05:30', end: '2026-12-25T00:00:00+05:30', reason: 'Repairs' }];

test('follows the opening hours', () => {
  assert.equal(placeStatus('Mo-Su 08:00-20:00', [], now, [])?.state, 'open');
  assert.equal(placeStatus('Mo-Su 14:00-20:00', [], now, [])?.state, 'closed');
});

test('a closure wins over the hours, even when there are none', () => {
  for (const hours of ['Mo-Su 08:00-20:00', undefined]) {
    assert.deepEqual(placeStatus(hours, closed, now, []), { state: 'closed', text: 'Closed now' });
  }
  assert.equal(placeStatus(undefined, closed, now, [], true)?.text, 'Closed at selected time');
});

test('says nothing without hours or a closure', () => {
  assert.equal(placeStatus(undefined, [], now, []), undefined);
});
