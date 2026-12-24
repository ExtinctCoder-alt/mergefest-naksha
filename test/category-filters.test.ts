import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATEGORIES, type Category } from '../src/categories.ts';
import { openCategoryFilters } from '../src/category-filters.ts';

const allCategories = Object.keys(CATEGORIES) as Category[];

function createStorage(initial?: string) {
  const data = new Map<string, string>();

  if (initial !== undefined) {
    data.set('naksha.category-filters.v2', initial);
  }

  return {
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

test('enables every category by default', () => {
  const filters = openCategoryFilters(createStorage);

  assert.deepEqual(filters.enabled(), allCategories);
});

test('disables only the selected category', () => {
  const filters = openCategoryFilters(createStorage);

  filters.setEnabled('sports', false);

  assert.equal(filters.isEnabled('sports'), false);
  assert.equal(filters.isEnabled('academic'), true);
  assert.equal(filters.enabled().length, allCategories.length - 1);
});

test('can toggle a category on and off', () => {
  const filters = openCategoryFilters(createStorage);

  filters.toggle('health');
  assert.equal(filters.isEnabled('health'), false);

  filters.toggle('health');
  assert.equal(filters.isEnabled('health'), true);
});

test('remembers preferences between visits', () => {
  const storage = createStorage();
  const firstVisit = openCategoryFilters(() => storage);

  firstVisit.setEnabled('sports', false);
  firstVisit.setEnabled('health', false);

  const nextVisit = openCategoryFilters(() => storage);

  assert.equal(nextVisit.isEnabled('sports'), false);
  assert.equal(nextVisit.isEnabled('health'), false);
  assert.equal(nextVisit.isEnabled('academic'), true);
});

test('enables newly added categories when restoring saved preferences', () => {
  const storage = createStorage(JSON.stringify(['academic']));

  const filters = openCategoryFilters(() => storage);

  assert.equal(filters.isEnabled('academic'), false);
  assert.equal(filters.isEnabled('food'), true);
});

test('ignores invalid saved category names', () => {
  const storage = createStorage(
    JSON.stringify(['academic', 'invalid-category', 'sports']),
  );

  const filters = openCategoryFilters(() => storage);

  assert.deepEqual(
    filters.enabled(),
    allCategories.filter(
      (category) => !['academic', 'sports'].includes(category),
    ),
  );
});

test('continues working when storage is unavailable', () => {
  const unavailableStorage = () => {
    throw new Error('Storage is blocked');
  };

  const filters = openCategoryFilters(unavailableStorage);

  assert.equal(filters.isEnabled('sports'), true);

  filters.setEnabled('sports', false);

  assert.equal(filters.isEnabled('sports'), false);
});

test('shows all categories and remembers the state', () => {
  const storage = createStorage();
  const filters = openCategoryFilters(() => storage);

  filters.setEnabled('sports', false);
  filters.setEnabled('health', false);

  filters.showAll();

  assert.deepEqual(filters.enabled(), allCategories);

  const nextVisit = openCategoryFilters(() => storage);

  assert.deepEqual(nextVisit.enabled(), allCategories);
});

test('clears all categories and remembers the state', () => {
  const storage = createStorage();
  const filters = openCategoryFilters(() => storage);

  filters.clearAll();

  assert.deepEqual(filters.enabled(), []);
  for (const category of allCategories) {
    assert.equal(filters.isEnabled(category), false);
  }

  const nextVisit = openCategoryFilters(() => storage);
  assert.deepEqual(nextVisit.enabled(), []);

  nextVisit.showAll();
  assert.deepEqual(nextVisit.enabled(), allCategories);
});

function createLink(value: string | null = null) {
  const written: string[] = [];
  return { written, read: () => value, write: (next: string) => void written.push(next) };
}

test('a plain link keeps using the saved choice and stays plain', () => {
  const storage = createStorage('["sports"]');
  const link = createLink();
  const filters = openCategoryFilters(() => storage, link);

  assert.equal(filters.isEnabled('sports'), false);
  filters.syncLink();
  assert.deepEqual(link.written, []);
});

test('a link wins over the saved choice without overwriting it', () => {
  const storage = createStorage('["sports"]');
  const filters = openCategoryFilters(() => storage, createLink('sports,food,nonsense'));

  assert.deepEqual(filters.enabled(), ['sports', 'food']);
  assert.equal(storage.getItem('naksha.category-filters.v2'), '["sports"]');
});

test('changing a checkbox saves the choice and writes it to the link', () => {
  const storage = createStorage('["sports"]');
  const link = createLink('sports,food');
  const filters = openCategoryFilters(() => storage, link);

  filters.setEnabled('food', false);

  assert.deepEqual(link.written, ['sports']);
  assert.equal(openCategoryFilters(() => storage).enabled().join(), 'sports');
});

test('"Show all" and "Clear" have their own values in the link', () => {
  const link = createLink();
  const filters = openCategoryFilters(createStorage, link);

  filters.clearAll();
  filters.showAll();

  assert.deepEqual(link.written, ['none', 'all']);
  assert.deepEqual(openCategoryFilters(createStorage, createLink('none')).enabled(), []);
  const saved = () => createStorage('["sports"]');
  assert.deepEqual(openCategoryFilters(saved, createLink('all')).enabled(), allCategories);
});

test('a link naming no known category is ignored', () => {
  const storage = createStorage('["sports"]');
  for (const value of ['', 'nonsense']) {
    assert.equal(openCategoryFilters(() => storage, createLink(value)).isEnabled('sports'), false);
  }
});
