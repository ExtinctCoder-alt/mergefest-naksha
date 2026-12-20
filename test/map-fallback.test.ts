import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BASEMAP_TIMEOUT,
  BasemapLoader,
  checkTileAvailability,
  FALLBACK_STYLE,
  ensurePlaceLayers,
  fallbackPlaceNames,
  supportsWebGL2,
  syncMapToolbar,
  watchMapContext,
} from '../src/map-fallback.ts';

const data = JSON.parse(readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8'));
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function harness(overrides: Partial<ConstructorParameters<typeof BasemapLoader<string>>[0]> = {}) {
  const state = { fallback: 0, errors: [] as boolean[], busy: [] as boolean[], applied: [] as string[] };
  const loader = new BasemapLoader<string>({
    fetchStyle: async () => 'remote',
    applyStyle: async (style) => { state.applied.push(style); },
    restoreFallback: () => { state.fallback++; },
    setError: (visible) => { state.errors.push(visible); },
    setBusy: (busy) => { state.busy.push(busy); },
    retryDelay: false,
    ...overrides,
  });
  return { loader, state };
}

test('fallback style is local and every place name is available without WebGL2', () => {
  assert.deepEqual(Object.keys(FALLBACK_STYLE.sources), []);
  assert.equal(FALLBACK_STYLE.layers[0]?.type, 'background');
  const names = fallbackPlaceNames(data);
  assert.equal(names.length, data.features.length);
  assert.equal(new Set(names).size, data.features.length);
  assert.equal(supportsWebGL2(() => ({ getContext: (type) => type === 'webgl2' ? {} : null })), true);
  assert.equal(supportsWebGL2(() => ({ getContext: () => null })), false);
  assert.equal(BASEMAP_TIMEOUT, 10_000);
});

test('a brief context loss does not flash the text view', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const map = new EventEmitter();
  const changes: boolean[] = [];
  watchMapContext(map, (visible) => changes.push(visible));
  map.emit('webglcontextlost');
  t.mock.timers.tick(500);
  map.emit('webglcontextrestored');
  map.emit('render');
  t.mock.timers.tick(12_000);
  assert.deepEqual(changes, []);
});

test('the text view stays up until a restored map renders, even across repeated losses', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const map = new EventEmitter();
  const changes: boolean[] = [];
  watchMapContext(map, (visible) => changes.push(visible));
  map.emit('webglcontextlost');
  t.mock.timers.tick(1500);
  assert.deepEqual(changes, [true]);
  map.emit('webglcontextrestored');
  map.emit('webglcontextlost');
  map.emit('render');
  t.mock.timers.tick(12_000);
  map.emit('webglcontextrestored');
  assert.deepEqual(changes, [true]);
  map.emit('render');
  map.emit('render');
  assert.deepEqual(changes, [true, false]);
  map.emit('webglcontextlost');
  t.mock.timers.tick(1500);
  map.emit('webglcontextrestored');
  map.emit('render');
  assert.deepEqual(changes, [true, false, true, false]);
});

for (const openNow of [true, false]) {
  test(`the toolbar comes back as it was when the map recovers, with Open now ${openNow ? 'on' : 'off'}`, (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const map = new EventEmitter();
    const list = { hidden: false };
    const print = { hidden: false };
    const openNowButton = { hidden: false };
    const openNowNote = { hidden: !openNow };
    const toolbar = { buttons: [list, print, openNowButton], openNowNote };
    const hidden = () => [list, print, openNowButton, openNowNote].map((item) => item.hidden);
    watchMapContext(map, (visible) => syncMapToolbar(toolbar, !visible, openNow));

    map.emit('webglcontextlost');
    t.mock.timers.tick(1500);
    assert.deepEqual(hidden(), [true, true, true, true]);
    map.emit('webglcontextrestored');
    map.emit('render');
    assert.deepEqual(hidden(), [false, false, false, !openNow]);
  });
}

test('main.ts hides and shows the map toolbar only through syncMapToolbar', () => {
  // Hiding a button in one place and showing it in another is how Open now got lost (#207).
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /\b(?:listButton|printButton|openNowButton|openNowNote)\.hidden\s*=/);
  const recovery = main.slice(main.indexOf('watchMapContext(map'), main.indexOf('function restoreSelection'));
  assert.match(recovery, /syncMapToolbar\(mapToolbar, true, openNowOnly\)/);
});

test('reinstalling map content does not duplicate its source or layers', () => {
  const sources = new Set<string>();
  const layers = new Map<string, object>();
  let sourceAdds = 0;
  const addSource = () => { sourceAdds++; sources.add('places'); };
  const addLayer = (layer: { id: string }) => { layers.set(layer.id, layer); };
  const install = () => ensurePlaceLayers(
    () => sources.has('places'),
    addSource,
    (id) => layers.has(id),
    addLayer,
    { type: 'geojson', data },
    [{ id: 'places' }, { id: 'place-labels' }],
  );
  install();
  install();
  assert.equal(sourceAdds, 1);
  assert.deepEqual([...layers.keys()], ['places', 'place-labels']);
});

test('failed style requests retain fallback and show the error', async () => {
  const { loader, state } = harness({ fetchStyle: async () => { throw new Error('HTTP failure'); } });
  assert.equal(await loader.load(), false);
  assert.ok(state.fallback >= 2);
  assert.deepEqual(state.errors, [true]);
});

test('a hanging style request times out and retry can recover', async () => {
  let requests = 0;
  const { loader, state } = harness({
    requestTimeout: 15,
    fetchStyle: async () => ++requests === 1 ? new Promise<string>(() => {}) : 'recovered',
  });
  assert.equal(await loader.load(), false);
  assert.deepEqual(state.errors, [true]);
  assert.equal(await loader.load(), true);
  assert.deepEqual(state.applied, ['recovered']);
  assert.deepEqual(state.errors, [true, false]);
});

test('an older late response cannot overwrite a newer retry', async () => {
  let resolveOld!: (style: string) => void;
  let requests = 0;
  const { loader, state } = harness({
    fetchStyle: () => ++requests === 1
      ? new Promise<string>((resolve) => { resolveOld = resolve; })
      : Promise.resolve('new'),
  });
  const old = loader.load();
  await tick();
  assert.equal(await loader.load(), true);
  resolveOld('old');
  assert.equal(await old, false);
  assert.deepEqual(state.applied, ['new']);
});

test('a style application failure restores fallback, a timeout does not discard the attempt', async () => {
  const failed = harness({ applyStyle: async () => { throw new Error('invalid style'); } });
  assert.equal(await failed.loader.load(), false);
  assert.deepEqual(failed.state.errors, [true]);

  const hanging = harness({ styleTimeout: 15, applyStyle: async () => new Promise<void>(() => {}) });
  assert.equal(await hanging.loader.load(), false);
  assert.deepEqual(hanging.state.errors, [true]);
  assert.equal(hanging.state.fallback, 1);
});

test('one successful tile is enough even while another hangs or fails', async () => {
  const urls = [new URL('https://example.test/14.pbf'), new URL('https://example.test/15.pbf')];
  const signal = new AbortController().signal;
  const tile = () => new Response(new Uint8Array([26, 1, 0]));
  await checkTileAvailability(urls, signal, async (url) =>
    String(url).endsWith('14.pbf') ? new Promise<Response>(() => {}) : tile());
  await checkTileAvailability(urls, signal, async (url) =>
    String(url).endsWith('14.pbf') ? new Response('', { status: 404 }) : tile());
  await assert.rejects(checkTileAvailability(urls, signal, async () => new Response('', { status: 404 })));
  await assert.rejects(checkTileAvailability(urls, signal, async () =>
    new Response('<html>Not a tile</html>', { headers: { 'content-type': 'text/html' } })));
});

test('a request that finishes after the warning automatically clears it', async () => {
  let complete!: (style: string) => void;
  const { loader, state } = harness({
    requestTimeout: 10,
    fetchStyle: () => new Promise<string>((resolve) => { complete = resolve; }),
  });
  assert.equal(await loader.load(), false);
  assert.deepEqual(state.errors, [true]);
  assert.equal(state.fallback, 1);
  complete('late tiles');
  await tick();
  assert.deepEqual(state.applied, ['late tiles']);
  assert.deepEqual(state.errors, [true, false]);
});

test('a failed tile request is retried automatically and recovers without a click', async () => {
  let requests = 0;
  const { loader, state } = harness({
    retryDelay: 10,
    fetchStyle: async () => {
      if (++requests === 1) throw new Error('Blocked');
      return 'recovered';
    },
  });
  assert.equal(await loader.load(), false);
  await tick(30);
  assert.deepEqual(state.errors, [true, false]);
  assert.deepEqual(state.applied, ['recovered']);
});

test('fallback labels use local system fonts and missing tile events are not global failures', () => {
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(main, /className = 'fallback-label'/);
  assert.match(main, /if \(usingRemoteStyle\)\s*\{\s*layers\.push/);
  assert.doesNotMatch(css, /\.fallback-label[^}]*font-family:\s*['"]Noto Sans/i);
  assert.doesNotMatch(main, /map\.on\(['"]error['"]/);
  const loader = main.slice(main.indexOf('const basemapLoader'), main.indexOf('retryButton.addEventListener'));
  assert.doesNotMatch(loader, /['"]idle['"]|querySourceFeatures/);
  const theme = main.slice(main.indexOf('onThemeChange = () =>'), main.indexOf('function eventPlaces'));
  assert.doesNotMatch(theme, /basemapLoader\.load\(|map\.setStyle\(/);
  assert.match(main, /ensurePlaceLayers\(/);
  assert.equal((main.match(/map\.on\('click', 'places'/g) ?? []).length, 1);
  assert.equal((main.match(/map\.on\('mouseenter', 'places'/g) ?? []).length, 1);
  assert.equal((main.match(/map\.on\('mouseleave', 'places'/g) ?? []).length, 1);
});

test('pin state is declared before a place link opens on load', () => {
  // openPopup closes the pin card, and a place link in the URL calls it while
  // main.ts is still running, so the pin variables have to exist by then.
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const declared = main.indexOf('let pinCard: Popup | undefined;');
  assert.ok(declared > 0);
  assert.ok(declared < main.indexOf('function openPopup('));
  assert.ok(declared < main.indexOf('openPopup(initialPlace'));
});
