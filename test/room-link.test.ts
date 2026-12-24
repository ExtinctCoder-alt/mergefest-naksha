import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePlaceId, selectedPlaceId } from '../src/place-link.ts';
import { formatRoomHash, resolveRoomLink, roomShareUrl } from '../src/room-link.ts';

test('formatRoomHash and roomShareUrl encode IDs and keep path and query', () => {
  assert.equal(formatRoomHash('sample-hall', 'b'), '#room=sample-hall/b');
  assert.equal(formatRoomHash('hall a', 'room/1'), '#room=hall%20a/room%2F1');
  assert.equal(
    roomShareUrl(
      { origin: 'https://imgiitroorkee.github.io', pathname: '/mergefest-naksha/pr-75/', search: '?date=2026-12-18' },
      'sample-hall',
      '101',
    ),
    'https://imgiitroorkee.github.io/mergefest-naksha/pr-75/?date=2026-12-18#room=sample-hall/101',
  );
  assert.equal(
    roomShareUrl({ origin: 'http://localhost:5173', pathname: '/', search: '' }, 'sample-hall', 'b'),
    'http://localhost:5173/#room=sample-hall/b',
  );
});

test('resolveRoomLink parses room links and follows retired building IDs', () => {
  const resolve = (id: string) => (id === 'old-hall' ? 'sample-hall' : id === 'sample-hall' ? 'sample-hall' : undefined);
  assert.deepEqual(resolveRoomLink('#room=sample-hall/b', resolve), {
    room: { building: 'sample-hall', roomId: 'b' },
  });
  assert.deepEqual(resolveRoomLink('#room=old-hall/b', resolve), {
    room: { building: 'sample-hall', roomId: 'b' },
  });
  assert.deepEqual(resolveRoomLink('#room=hall%20a/room%2F1', (id) => (id === 'hall a' ? 'hall a' : undefined)), {
    room: { building: 'hall a', roomId: 'room/1' },
  });
});

test('resolveRoomLink handles non-room, missing building and malformed hashes', () => {
  const resolve = (id: string) => (id === 'sample-hall' ? 'sample-hall' : undefined);
  assert.equal(resolveRoomLink('', resolve), undefined);
  assert.equal(resolveRoomLink('#central-library', resolve), undefined);
  assert.equal(resolveRoomLink('#event=abc', resolve), undefined);
  assert.equal(resolveRoomLink('#list=Tour/sbi', resolve), undefined);

  assert.equal(resolveRoomLink('#room=unknown-hall/b', resolve)?.notice, 'This room could not be found.');
  for (const hash of ['#room=', '#room=sample-hall', '#room=sample-hall/', '#room=/b', '#room=%E0%A4%A/b', '#room=sample-hall/%E0%A4%A']) {
    assert.equal(resolveRoomLink(hash, resolve)?.notice, 'This room link is invalid.', hash);
  }
});

test('room hashes take precedence over place IDs and static place paths', () => {
  assert.equal(parsePlaceId('#room=sample-hall/b'), undefined);
  assert.equal(selectedPlaceId('/place/central-library/', '#room=sample-hall/b'), undefined);
});
