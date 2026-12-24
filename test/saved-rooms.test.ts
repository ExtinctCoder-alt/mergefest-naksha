import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePlaceId } from '../src/place-ids.ts';
import { openSavedPlaces, openSavedRooms } from '../src/saved-places.ts';

const KEY = 'naksha.saved-rooms.v1';
const identity = (id: string) => id;

function memoryStorage(initial?: unknown) {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(KEY, JSON.stringify(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

function open(storage = memoryStorage(), resolve: (id: string) => string | undefined = identity) {
  const rooms = openSavedRooms(resolve, () => storage);
  assert.ok(rooms);
  return rooms;
}

const apj = { building: 'apj', id: '004', label: '004', name: 'APJ Block' };
const hall = { building: 'hall', id: '004', label: '004', name: 'Sample Hall' };

test('keeps rooms and trimmed notes across visits, in the order they were saved', () => {
  const storage = memoryStorage();
  const rooms = open(storage);
  rooms.save(apj);
  rooms.save(hall);
  rooms.save(apj);
  rooms.setNote(apj, '  Maths, Mon 9 am ');
  assert.deepEqual(open(storage).all(), [{ ...apj, note: 'Maths, Mon 9 am' }, { ...hall, note: '' }]);
  rooms.setNote(apj, ' ');
  assert.equal(open(storage).all()[0]!.note, '');
});

test('rooms with the same number in different buildings stay separate', () => {
  const rooms = open();
  rooms.save(apj);
  assert.equal(rooms.isSaved(hall), false);
  rooms.save(hall);
  rooms.setNote(hall, 'Physics');
  rooms.remove(apj);
  assert.deepEqual(rooms.all(), [{ ...hall, note: 'Physics' }]);
});

test('saving a room again after removing it brings its note back', () => {
  const rooms = open();
  rooms.save(apj);
  rooms.setNote(apj, 'Maths');
  rooms.remove(apj);
  assert.equal(rooms.isSaved(apj), false);
  rooms.save(apj);
  assert.equal(rooms.all()[0]!.note, 'Maths');
});

test('follows a retired building, and keeps the rooms of one that is gone', () => {
  const resolve = (id: string) => resolvePlaceId(id, new Set(['new-apj']), {
    apj: 'new-apj',
    hall: { reason: 'Demolished' },
  });
  const storage = memoryStorage([{ ...apj, note: '' }, { ...apj, building: 'new-apj', note: 'Maths' }, { ...hall, note: 'Physics' }]);
  const expected = [{ ...apj, building: 'new-apj', note: 'Maths' }, { ...hall, note: 'Physics' }];
  assert.deepEqual(open(storage, resolve).all(), expected);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)!), expected);
});

test('skips damaged entries and fills in missing text', () => {
  assert.deepEqual(open(memoryStorage({ rooms: [] })).all(), []);
  const damaged = [null, 'apj', { building: 'apj' }, { building: 'apj', id: '003', note: 5 }];
  assert.deepEqual(open(memoryStorage(damaged)).all(), [{ building: 'apj', id: '003', label: '003', name: '', note: '' }]);
});

test('starring a place leaves the saved rooms alone', () => {
  const storage = memoryStorage();
  const rooms = open(storage);
  rooms.save(apj);
  openSavedPlaces(identity, () => storage)!.toggleStar('sbi');
  assert.equal(rooms.isSaved(apj), true);
});

test('is undefined when storage is blocked, and keeps what was saved when it fills up', () => {
  assert.equal(openSavedRooms(identity, () => { throw new DOMException('Blocked', 'SecurityError'); }), undefined);
  const storage = memoryStorage();
  const rooms = open(storage);
  rooms.save(apj);
  storage.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  rooms.save(hall);
  assert.deepEqual(rooms.all(), [{ ...apj, note: '' }]);
});
