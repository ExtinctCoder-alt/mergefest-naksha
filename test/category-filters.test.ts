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
