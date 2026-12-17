import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category } from '../src/categories.ts';
import type { Place } from '../src/places.ts';
import { numberPlaces } from '../src/print-index.ts';

function place(name: string, category: Category): Place {
  return {
    type: 'Feature',
    properties: { id: name.toLowerCase(), name, category },
    geometry: { type: 'Point', coordinates: [77.896, 29.866] },
  };
}

test('numbers run through the categories, sorted by name in each', () => {
  const groups = numberPlaces([place('Pool', 'sports'), place('Library', 'academic'), place('LHC', 'academic')]);
  const lines = groups.flatMap((g) => g.places.map((p) => `${p.number}. ${p.place.properties.name}`));
  assert.deepEqual(lines, ['1. LHC', '2. Library', '3. Pool']);
});