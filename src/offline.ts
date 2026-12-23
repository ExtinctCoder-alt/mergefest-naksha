/// <reference types="vite-plugin-pwa/client" />
import { TILE_BOUNDS } from './campus.ts';
import type { Place } from './places.ts';

const DEFAULT_FONT_FACE = 'Noto Sans Medium';
export const MAP_CACHE_PREFIX = 'naksha-map-';
export const DEFAULT_MAP_CACHE_NAME = 'naksha-map-v1';
const PREWARM_CONCURRENCY = 4;

export function currentMapCacheName(): string {
  return (import.meta.env?.VITE_MAP_CACHE_NAME as string | undefined) || DEFAULT_MAP_CACHE_NAME;
}

/** Matches PR preview subpaths (/mergefest-naksha/pr-12/) so the main SW leaves them alone. */
export const PR_PREVIEW_PATH = /\/pr-\d+(\/|$)/;

/** Matches direct static/data files with extensions (.geojson, .json, .ics) so navigateFallback never swallows them. */
export const FILE_EXTENSION_PATH = /\.\w+$/;

/** Every campus vector tile path across zooms 14–17 (matches scripts/map-data.ts). */
export function campusTilePaths(bounds: readonly [number, number, number, number] = TILE_BOUNDS): string[] {
  const [west, south, east, north] = bounds;
  const paths: string[] = [];
  for (let z = 14; z <= 17; z++) {
    const n = 2 ** z;
    const column = (lng: number) => Math.floor(((lng + 180) / 360) * n);
    const row = (lat: number) =>
      Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2);
    for (let x = column(west); x <= column(east); x++) {
      for (let y = row(north); y <= row(south); y++) {
        paths.push(`${z}/${x}/${y}.pbf`);
      }
    }
  }
  return paths;
}

/** Font glyph PBF ranges needed by campus labels (matches scripts/map-inputs.ts). */
export function fontGlyphPaths(
  places: readonly Pick<Place, 'properties'>[],
  face: string = DEFAULT_FONT_FACE,
): string[] {
  const ranges = new Set<number>([0]);
  for (const place of places) {
    const text = place.properties.name;
    if (!text) continue;
    for (const char of text) {
      ranges.add(char.charCodeAt(0) & 0xff00);
    }
  }
  const encodedFace = encodeURIComponent(face);
  const paths = ['fonts/OFL.txt'];
  for (const start of [...ranges].sort((a, b) => a - b)) {
    paths.push(`fonts/${encodedFace}/${start}-${start + 255}.pbf`);
  }
  return paths;
}

/** All `/map/` assets needed so the full IITR campus works offline without manual panning. */
export function offlineMapUrls(mapRoot: URL, places: readonly Pick<Place, 'properties'>[]): string[] {
  const relative = [
    'buildings.json',
    'map-search.json',
    'campus.svg',
    ...fontGlyphPaths(places),
    ...campusTilePaths(),
  ];
  return [...new Set(relative.map((path) => new URL(path, mapRoot).href))];
}

export type OfflineState = 'downloading' | 'ready' | 'incomplete' | 'unconfirmed';
export type OfflineStatus = {
  state: OfflineState;
  cached: number;
  total: number;
  missing: number;
};

export type MapCacheLookup = {
  match: (url: string) => Promise<unknown>;
  put?: (url: string, response: Response) => Promise<void>;
};

export type OfflineCacheInspection = {
  available: boolean;
  cached: number;
  missing: string[];
};

function isCachedResponse(value: unknown): boolean {
  if (!value) return false;
  if (typeof value === 'object' && 'ok' in value) return (value as { ok?: unknown }).ok === true;
  return true;
}

async function openMapCache(cacheName: string = currentMapCacheName()): Promise<MapCacheLookup | undefined> {
  if (typeof caches === 'undefined') return undefined;
  try {
    return await caches.open(cacheName);
  } catch {
    return undefined;
  }
}

/** Verifies every required URL against the active versioned map cache. */
export async function inspectOfflineCache(
  urls: readonly string[],
  cacheLookup?: () => Promise<MapCacheLookup | undefined>,
): Promise<OfflineCacheInspection> {
  let cache: MapCacheLookup | undefined;
  try {
    cache = await (cacheLookup ? cacheLookup() : openMapCache());
  } catch {
    return { available: false, cached: 0, missing: [...urls] };
  }
  if (!cache) return { available: false, cached: 0, missing: [...urls] };

  let cached = 0;
  const missing: string[] = [];
  const results = new Array<boolean>(urls.length);
  let index = 0;
  let failed = false;
  const workers = Array.from({ length: Math.min(16, urls.length) }, async () => {
    while (index < urls.length && !failed) {
      const i = index++;
      try {
        results[i] = isCachedResponse(await cache.match(urls[i]!));
      } catch {
        failed = true;
      }
    }
  });
  await Promise.all(workers);
  if (failed) return { available: false, cached: 0, missing: [...urls] };
  for (let i = 0; i < urls.length; i++) {
    if (results[i]) cached += 1;
    else missing.push(urls[i]!);
  }
  return { available: true, cached, missing };
}

/** Removes older `naksha-map-*` caches once the active cache is confirmed ready (never on PR previews). */
export async function pruneStaleMapCaches(
  keepCacheName: string = currentMapCacheName(),
  cacheStorage?: Pick<CacheStorage, 'keys' | 'delete'>,
  pathname: string = typeof location !== 'undefined' ? location.pathname : '',
): Promise<void> {
  if (PR_PREVIEW_PATH.test(pathname)) return;
  const storage = cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  if (!storage) return;
  try {
    const keys = await storage.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(MAP_CACHE_PREFIX) && key !== keepCacheName)
        .map((key) => storage.delete(key)),
    );
  } catch {
    // Ignore cache cleanup errors once readiness is confirmed.
  }
}

/** Fetches uncached URLs in small parallel batches and verifies the full list in the active cache. */
export async function prewarmUrls(
  urls: readonly string[],
  fetchFn: (url: string) => Promise<unknown> = (url) => fetch(url, { mode: 'cors' }),
  concurrency: number = PREWARM_CONCURRENCY,
  cacheLookup?: () => Promise<MapCacheLookup | undefined>,
  onProgress?: (status: OfflineStatus) => void,
  cacheStorage?: Pick<CacheStorage, 'keys' | 'delete'>,
  pathname?: string,
): Promise<OfflineStatus> {
  const total = urls.length;
  if (!total) return { state: 'ready', cached: 0, total: 0, missing: 0 };

  const lookup = cacheLookup ?? (() => openMapCache());
  let cache: MapCacheLookup | undefined;
  let cacheBlocked = false;
  try {
    cache = await lookup();
    if (!cache) cacheBlocked = true;
  } catch {
    cacheBlocked = true;
  }

  let toFetch: readonly string[] = urls;
  let done = 0;
  if (cache && !cacheBlocked) {
    const initial = await inspectOfflineCache(urls, async () => cache);
    if (!initial.available) {
      cacheBlocked = true;
    } else if (initial.missing.length === 0) {
      await pruneStaleMapCaches(currentMapCacheName(), cacheStorage, pathname);
      return { state: 'ready', cached: total, total, missing: 0 };
    } else {
      done = initial.cached;
      toFetch = initial.missing;
    }
  }

  if (cacheBlocked) {
    return { state: 'unconfirmed', cached: 0, total, missing: total };
  }

  const reportDownloading = () => {
    onProgress?.({ state: 'downloading', cached: done, total, missing: total - done });
  };
  reportDownloading();

  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, toFetch.length) }, async () => {
    while (index < toFetch.length) {
      const url = toFetch[index++]!;
      try {
        const res = await fetchFn(url);
        if (
          typeof Response !== 'undefined' &&
          res instanceof Response &&
          res.status === 200 &&
          cache &&
          typeof cache.put === 'function'
        ) {
          try {
            await cache.put(url, res.clone());
          } catch {
            // Let final cache verification report incomplete or unconfirmed.
          }
        }
        if (isCachedResponse(res) || res === undefined) {
          done += 1;
          reportDownloading();
        }
      } catch {
        // Record failure via final cache verification below.
      }
    }
  });
  await Promise.all(workers);

  const inspection = await inspectOfflineCache(urls, async () => cache);
  if (!inspection.available) {
    return { state: 'unconfirmed', cached: 0, total, missing: total };
  }
  if (inspection.missing.length === 0) {
    await pruneStaleMapCaches(currentMapCacheName(), cacheStorage, pathname);
    return { state: 'ready', cached: total, total, missing: 0 };
  }
  return {
    state: 'incomplete',
    cached: inspection.cached,
    total,
    missing: inspection.missing.length,
  };
}

function showUpdateBanner(onReload: () => Promise<void>): void {
  if (document.querySelector('.offline-update-banner')) return;
  const banner = document.createElement('div');
  banner.className = 'offline-update-banner';
  banner.setAttribute('role', 'status');

  const text = document.createElement('span');
  text.textContent = 'New map data available.';

  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = 'Reload';
  reload.addEventListener('click', () => {
    reload.disabled = true;
    void navigator.serviceWorker?.getRegistration().then((reg) => {
      reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    });
    void onReload();
    window.setTimeout(() => window.location.reload(), 150);
  });

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'offline-update-dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss update notice');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => banner.remove());

  banner.append(text, reload, dismiss);
  document.body.append(banner);
}

export function registerOfflineSw(): void {
  if (import.meta.env?.DEV || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  void import('virtual:pwa-register').then(({ registerSW }) => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        showUpdateBanner(() => updateSW(true));
      },
    });
  });
}

/** Runs `run` only once a service worker controls the page so prewarm fetches enter the active map cache. */
export function whenServiceWorkerControls(
  sw: Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'> | undefined,
  run: () => void,
): void {
  if (!sw) return;
  if (sw.controller) {
    run();
    return;
  }
  sw.addEventListener('controllerchange', () => run(), { once: true });
}

export type OfflineController = { retry: () => void };

export function setUpOffline(
  mapRoot: URL,
  places: readonly Pick<Place, 'properties'>[],
  whenReady?: (run: () => void) => void,
  onStatus?: (status: OfflineStatus) => void,
): OfflineController {
  if (import.meta.env?.DEV || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { retry: () => {} };
  }

  const urls = offlineMapUrls(mapRoot, places);
  let inFlight: Promise<OfflineStatus> | undefined;
  let started = false;

  const emit = (status: OfflineStatus) => onStatus?.(status);

  const runDownload = (): void => {
    if (inFlight) return;
    const job = prewarmUrls(urls, undefined, PREWARM_CONCURRENCY, undefined, emit);
    inFlight = job;
    void job.then((finalStatus) => {
      inFlight = undefined;
      emit(finalStatus);
    });
  };

  const prewarm = () => {
    if (started) return;
    started = true;
    if (whenReady) whenReady(runDownload);
    else runDownload();
  };

  whenServiceWorkerControls(navigator.serviceWorker, prewarm);
  registerOfflineSw();

  return {
    retry: () => {
      if (!navigator.serviceWorker.controller) return;
      runDownload();
    },
  };
}
