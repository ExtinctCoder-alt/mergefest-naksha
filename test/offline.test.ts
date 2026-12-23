import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tilePaths } from '../scripts/map-data.ts';
import { fontRanges } from '../scripts/map-inputs.ts';
import {
  DEFAULT_MAP_CACHE_NAME,
  FILE_EXTENSION_PATH,
  PR_PREVIEW_PATH,
  campusTilePaths,
  fontGlyphPaths,
  inspectOfflineCache,
  offlineMapUrls,
  prewarmUrls,
  pruneStaleMapCaches,
  whenServiceWorkerControls,
} from '../src/offline.ts';
import type { PlaceCollection } from '../src/places.ts';

test('campusTilePaths yields all 447 campus vector tiles across zooms 14–17', () => {
  const paths = campusTilePaths();
  assert.deepEqual(paths, [...tilePaths()]);
  assert.equal(paths.length, 447);
  assert.ok(paths[0]!.startsWith('14/'));
  assert.ok(paths.at(-1)!.startsWith('17/'));
});

test('fontGlyphPaths matches map-inputs fontRanges on place.properties.name and handles empty or duplicate inputs', () => {
  assert.deepEqual(fontGlyphPaths([]), ['fonts/OFL.txt', 'fonts/Noto%20Sans%20Medium/0-255.pbf']);

  const samplePlaces = [
    { properties: { id: 'central-library', category: 'academic' as const, name: 'Central Library', name_hi: 'महात्मा गाँधी केन्द्रीय पुस्तकालय' } },
    { properties: { id: 'main-building', category: 'academic' as const, name: 'मुख्य भवन' } },
  ];
  const paths = fontGlyphPaths(samplePlaces);
  const expectedRanges = [...fontRanges(samplePlaces.map((p) => p.properties.name))].sort((a, b) => a - b);
  assert.deepEqual(paths, [
    'fonts/OFL.txt',
    ...expectedRanges.map((start) => `fonts/Noto%20Sans%20Medium/${start}-${start + 255}.pbf`),
  ]);

  // name_hi-only Devanagari characters are not built by scripts/build-map.ts and must not cause a 404.
  const hiOnlyPaths = fontGlyphPaths([
    { properties: { id: 'central-library', category: 'academic', name: 'Central Library', name_hi: 'महात्मा गाँधी केन्द्रीय पुस्तकालय' } },
  ]);
  assert.deepEqual(hiOnlyPaths, ['fonts/OFL.txt', 'fonts/Noto%20Sans%20Medium/0-255.pbf']);
});

test('offlineMapUrls resolves buildings.json, map-search.json, campus.svg, fonts, and tiles relative to mapRoot', () => {
  const places = JSON.parse(readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8')) as PlaceCollection;
  const mapBase = 'https://imgiitroorkee.github.io/mergefest-naksha/map/';
  const prodUrls = offlineMapUrls(new URL(mapBase), places.features);
  assert.equal(new Set(prodUrls).size, prodUrls.length);
  assert.ok(prodUrls.includes(mapBase + 'buildings.json'));
  assert.ok(prodUrls.includes(mapBase + 'map-search.json'));
  assert.ok(prodUrls.includes(mapBase + 'campus.svg'));
  assert.ok(prodUrls.includes(mapBase + 'fonts/OFL.txt'));
  assert.ok(prodUrls.some((url) => url.endsWith('.pbf')));

  // PR preview fetches from one directory above (/mergefest-naksha/map/)
  const previewMapRoot = new URL('/mergefest-naksha/map/', 'https://imgiitroorkee.github.io/mergefest-naksha/pr-12/');
  const previewUrls = offlineMapUrls(previewMapRoot, places.features);
  assert.ok(previewUrls.includes(mapBase + 'buildings.json'));
  assert.ok(previewUrls.includes(mapBase + 'map-search.json'));
});

test('navigateFallbackDenylist patterns exclude PR previews and files with extensions without matching app routes', () => {
  assert.equal(PR_PREVIEW_PATH.test('/mergefest-naksha/pr-12/'), true);
  assert.equal(PR_PREVIEW_PATH.test('/mergefest-naksha/pr-248/cards.html'), true);
  assert.equal(PR_PREVIEW_PATH.test('/pr-1'), true);
  assert.equal(PR_PREVIEW_PATH.test('/mergefest-naksha/'), false);
  assert.equal(PR_PREVIEW_PATH.test('/mergefest-naksha/practice/'), false);

  assert.equal(FILE_EXTENSION_PATH.test('/mergefest-naksha/places.geojson'), true);
  assert.equal(FILE_EXTENSION_PATH.test('/mergefest-naksha/events.json'), true);
  assert.equal(FILE_EXTENSION_PATH.test('/mergefest-naksha/events.ics'), true);
  assert.equal(FILE_EXTENSION_PATH.test('/mergefest-naksha/'), false);
});

test('whenServiceWorkerControls waits for controllerchange when no controller is active yet', () => {
  let called = 0;
  let listener: (() => void) | undefined;

  whenServiceWorkerControls(
    {
      controller: null,
      addEventListener: (_type: string, cb: EventListenerOrEventListenerObject) => {
        listener = cb as () => void;
      },
    },
    () => {
      called += 1;
    },
  );
  assert.equal(called, 0);
  assert.ok(listener);
  listener();
  assert.equal(called, 1);

  // When controller is already active, runs immediately.
  whenServiceWorkerControls(
    {
      controller: {} as ServiceWorker,
      addEventListener: () => {
        throw new Error('should not register listener when already controlled');
      },
    },
    () => {
      called += 1;
    },
  );
  assert.equal(called, 2);
});

test('prewarmUrls skips cached entries, caps parallel requests, reports incomplete on failure, and retries only missing URLs', async () => {
  const emptyStatus = await prewarmUrls([], async () => {
    throw new Error('should not run');
  });
  assert.deepEqual(emptyStatus, { state: 'ready', cached: 0, total: 0, missing: 0 });

  const urls = Array.from({ length: 12 }, (_, i) => 'https://example.org/' + i + '.pbf');
  const cached = new Set([urls[0]!, urls[5]!, urls[11]!]);
  let active = 0;
  let maxActive = 0;
  const firstRunSeen: string[] = [];

  const firstStatus = await prewarmUrls(
    urls,
    async (url) => {
      firstRunSeen.push(url);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      if (url.endsWith('/3.pbf')) throw new Error('network error');
      if (url.endsWith('/4.pbf')) return { ok: false };
      cached.add(url);
      return { ok: true };
    },
    4,
    async () => ({
      match: async (url) => (cached.has(url) ? { ok: true } : undefined),
    }),
  );

  assert.equal(firstRunSeen.length, urls.length - 3);
  assert.ok(maxActive <= 4, 'expected at most 4 parallel fetches, got ' + maxActive);
  assert.deepEqual(firstStatus, { state: 'incomplete', cached: 10, total: 12, missing: 2 });

  // Retry fetches only the 2 missing URLs without re-downloading cached entries.
  const retrySeen: string[] = [];
  const retryStatus = await prewarmUrls(
    urls,
    async (url) => {
      retrySeen.push(url);
      cached.add(url);
      return { ok: true };
    },
    4,
    async () => ({
      match: async (url) => (cached.has(url) ? { ok: true } : undefined),
    }),
  );
  assert.deepEqual(retrySeen.sort(), [urls[3]!, urls[4]!]);
  assert.deepEqual(retryStatus, { state: 'ready', cached: 12, total: 12, missing: 0 });

  // When Cache Storage throws (blocked/quota), prewarmUrls reports unconfirmed instead of ready.
  const blockedStatus = await prewarmUrls(
    urls.slice(0, 2),
    async () => ({ ok: true }),
    2,
    async () => ({
      match: async () => {
        throw new Error('SecurityError');
      },
    }),
  );
  assert.deepEqual(blockedStatus, { state: 'unconfirmed', cached: 0, total: 2, missing: 2 });
});

test('inspectOfflineCache ignores stale caches and pruneStaleMapCaches removes old naksha-map-* caches only', async () => {
  const urls = ['https://example.org/map/map-search.json', 'https://example.org/map/14/1/2.pbf'];
  const cachesByName = new Map<string, Set<string>>([
    ['naksha-map-old', new Set(urls)],
    [DEFAULT_MAP_CACHE_NAME, new Set([urls[0]!])],
    ['other-cache', new Set(urls)],
  ]);

  const inspection = await inspectOfflineCache(urls, async () => ({
    match: async (url) => (cachesByName.get(DEFAULT_MAP_CACHE_NAME)?.has(url) ? { ok: true } : undefined),
  }));
  assert.equal(inspection.available, true);
  assert.equal(inspection.cached, 1);
  assert.deepEqual(inspection.missing, [urls[1]!]);

  const deleted: string[] = [];
  await pruneStaleMapCaches(DEFAULT_MAP_CACHE_NAME, {
    keys: async () => [...cachesByName.keys()],
    delete: async (key) => {
      deleted.push(key);
      return cachesByName.delete(key);
    },
  }, '/mergefest-naksha/');
  assert.deepEqual(deleted, ['naksha-map-old']);
  assert.equal(cachesByName.has(DEFAULT_MAP_CACHE_NAME), true);
  assert.equal(cachesByName.has('other-cache'), true);
});

test('prewarmUrls skips downloading progress when already cached and never prunes caches on PR previews', async () => {
  const urls = ['https://example.org/map/map-search.json', 'https://example.org/map/14/1/2.pbf'];
  const cachesByName = new Map<string, Set<string>>([
    ['naksha-map-main', new Set(urls)],
    [DEFAULT_MAP_CACHE_NAME, new Set(urls)],
  ]);
  const deleted: string[] = [];
  const storage = {
    keys: async () => [...cachesByName.keys()],
    delete: async (key: string) => {
      deleted.push(key);
      return cachesByName.delete(key);
    },
  };
  const progressStates: string[] = [];

  // PR preview path must leave the main site's cache untouched even when ready.
  const previewStatus = await prewarmUrls(
    urls,
    async () => {
      throw new Error('should not fetch already cached URLs');
    },
    2,
    async () => ({
      match: async (url) => (cachesByName.get(DEFAULT_MAP_CACHE_NAME)?.has(url) ? { ok: true } : undefined),
    }),
    (status) => progressStates.push(status.state),
    storage,
    '/mergefest-naksha/pr-12/',
  );
  assert.deepEqual(previewStatus, { state: 'ready', cached: 2, total: 2, missing: 0 });
  assert.deepEqual(progressStates, []);
  assert.deepEqual(deleted, []);
  assert.equal(cachesByName.has('naksha-map-main'), true);

  // Direct pruneStaleMapCaches check for preview vs main path.
  await pruneStaleMapCaches(DEFAULT_MAP_CACHE_NAME, storage, '/pr-12');
  assert.deepEqual(deleted, []);
  assert.equal(cachesByName.has('naksha-map-main'), true);

  await pruneStaleMapCaches(DEFAULT_MAP_CACHE_NAME, storage, '/');
  assert.deepEqual(deleted, ['naksha-map-main']);
  assert.equal(cachesByName.has(DEFAULT_MAP_CACHE_NAME), true);
});
