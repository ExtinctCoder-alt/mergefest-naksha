import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activeOverviewSelection,
  nearestDot,
  syncOverviewList,
  syncOverviewMarkers,
  type OverviewMarker,
} from '../src/campus-projection.ts';
import { openCategoryFilters } from '../src/category-filters.ts';
import type { Place } from '../src/places.ts';

function memoryFilters() {
  const store = new Map<string, string>();
  return openCategoryFilters(() => ({
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  }));
}

function place(id: string, category: Place['properties']['category'], lng: number, lat: number): Place {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: { id, category, name: id },
  };
}

function marker(p: Place, x: number, y: number): OverviewMarker<{ hidden: boolean; style: { display: string } }> {
  return {
    place: p,
    dot: { hidden: false, style: { display: '' } },
    x,
    y,
    visible: true,
  };
}

test('syncOverviewMarkers hides dots from disabled categories and restores them when re-enabled', () => {
  const filters = memoryFilters();
  const bhawan = marker(place('rajendra-bhawan', 'bhawan', 77.895, 29.866), 100, 120);
  const academic = marker(place('central-library', 'academic', 77.896, 29.867), 140, 150);
  const food = marker(place('nescafe', 'food', 77.897, 29.868), 180, 190);
  const markers = [bhawan, academic, food];

  filters.toggle('bhawan');
  const visibleAfterDisable = syncOverviewMarkers(markers, filters);
  assert.deepEqual(visibleAfterDisable.map(m => m.place.properties.id), ['central-library', 'nescafe']);
  assert.equal(bhawan.visible, false);
  assert.equal(bhawan.dot.hidden, true);
  assert.equal(bhawan.dot.style.display, 'none');
  assert.equal(academic.visible, true);
  assert.equal(academic.dot.hidden, false);
  assert.equal(academic.dot.style.display, '');

  filters.toggle('bhawan');
  const visibleAfterRestore = syncOverviewMarkers(markers, filters);
  assert.equal(visibleAfterRestore.length, 3);
  assert.equal(bhawan.visible, true);
  assert.equal(bhawan.dot.hidden, false);
  assert.equal(bhawan.dot.style.display, '');
});

test('syncOverviewMarkers applies pre-existing filter state even when categories were disabled before mount', () => {
  const filters = memoryFilters();
  filters.toggle('bhawan');
  filters.toggle('food');

  const bhawan = marker(place('govind-bhawan', 'bhawan', 77.894, 29.865), 80, 90);
  const academic = marker(place('main-building', 'academic', 77.896, 29.866), 130, 140);
  const food = marker(place('canteen', 'food', 77.895, 29.867), 150, 160);

  const visible = syncOverviewMarkers([bhawan, academic, food], filters);
  assert.deepEqual(visible.map(m => m.place.properties.id), ['main-building']);
  assert.equal(bhawan.dot.hidden, true);
  assert.equal(food.dot.hidden, true);
  assert.equal(academic.dot.hidden, false);
});

test('nearestDot ignores hidden markers for both nearby taps and overlapping coordinates', () => {
  const filters = memoryFilters();
  const hiddenBhawan = marker(place('rajendra-bhawan', 'bhawan', 77.895, 29.866), 100, 100);
  const overlappingFood = marker(place('bhawan-canteen', 'food', 77.895, 29.866), 100, 100);
  const nearbyAcademic = marker(place('central-library', 'academic', 77.896, 29.866), 112, 100);
  const markers = [hiddenBhawan, overlappingFood, nearbyAcademic];

  // With all enabled, the first overlapping marker wins at (100, 100).
  assert.equal(nearestDot(syncOverviewMarkers(markers, filters), { x: 100, y: 100 }, 1), hiddenBhawan);

  // Disabling bhawan leaves the overlapping food marker selectable at the exact same spot.
  filters.toggle('bhawan');
  assert.equal(nearestDot(syncOverviewMarkers(markers, filters), { x: 100, y: 100 }, 1), overlappingFood);

  // Disabling food too means a tap at (102, 100) falls through to the nearby visible academic dot.
  filters.toggle('food');
  const onlyAcademic = syncOverviewMarkers(markers, filters);
  assert.equal(nearestDot(onlyAcademic, { x: 102, y: 100 }, 1), nearbyAcademic);

  // Tapping directly on (100, 100) at zoom=2 (hit radius 12) selects nothing when no visible dot is in range.
  assert.equal(nearestDot(onlyAcademic, { x: 100, y: 100 }, 2), undefined);
});

test('activeOverviewSelection hides the selection ring when the selected category is disabled and restores it when re-enabled', () => {
  const filters = memoryFilters();
  const bhawan = marker(place('rajendra-bhawan', 'bhawan', 77.895, 29.866), 100, 100);
  const academic = marker(place('central-library', 'academic', 77.896, 29.866), 140, 150);
  const markers = [bhawan, academic];

  assert.equal(activeOverviewSelection(undefined), undefined);
  assert.equal(activeOverviewSelection(bhawan), bhawan);

  // Unchecking bhawan hides both the dot and the selection ring while keeping the selected reference.
  filters.toggle('bhawan');
  syncOverviewMarkers(markers, filters);
  assert.equal(activeOverviewSelection(bhawan), undefined);
  assert.equal(activeOverviewSelection(academic), academic);

  // Re-enabling bhawan restores the selection ring on the still-selected place.
  filters.toggle('bhawan');
  syncOverviewMarkers(markers, filters);
  assert.equal(activeOverviewSelection(bhawan), bhawan);
});

function classMarker(p: Place, x: number, y: number) {
  const classes = new Set<string>();
  return {
    place: p,
    dot: {
      hidden: false,
      style: { display: '' },
      classList: {
        toggle(token: string, force?: boolean) {
          const next = force ?? !classes.has(token);
          if (next) classes.add(token);
          else classes.delete(token);
          return next;
        },
        has: (token: string) => classes.has(token),
      },
    },
    x,
    y,
    visible: true,
  };
}

test('syncOverviewList highlights list members, dims others, respects filters, and clears cleanly', () => {
  const filters = memoryFilters();
  const lib = classMarker(place('central-library', 'academic', 77.895, 29.865), 100, 120);
  const sbi = classMarker(place('sbi', 'services', 77.896, 29.865), 140, 130);
  const food = classMarker(place('nescafe', 'food', 77.897, 29.866), 180, 140);
  const markers = [lib, sbi, food];
  const list = new Set(['central-library', 'sbi']);

  const highlighted = syncOverviewList(markers, list);
  assert.deepEqual(highlighted.map(m => m.place.properties.id), ['central-library', 'sbi']);
  assert.equal(lib.dot.classList.has('list-member'), true);
  assert.equal(lib.dot.classList.has('dimmed'), false);
  assert.equal(sbi.dot.classList.has('list-member'), true);
  assert.equal(sbi.dot.classList.has('dimmed'), false);
  assert.equal(food.dot.classList.has('list-member'), false);
  assert.equal(food.dot.classList.has('dimmed'), true);

  // Disabling services hides sbi from returned visible members while keeping class state synced.
  filters.toggle('services');
  syncOverviewMarkers(markers, filters);
  const filtered = syncOverviewList(markers, list);
  assert.deepEqual(filtered.map(m => m.place.properties.id), ['central-library']);
  assert.equal(sbi.dot.classList.has('list-member'), true);
  assert.equal(sbi.dot.classList.has('dimmed'), false);

  // Clearing list removes both classes from all markers.
  assert.deepEqual(syncOverviewList(markers, undefined), []);
  for (const m of markers) {
    assert.equal(m.dot.classList.has('list-member'), false);
    assert.equal(m.dot.classList.has('dimmed'), false);
  }
});
