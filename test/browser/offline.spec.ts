import { expect, test, type Route } from '@playwright/test';

const MAP_SEARCH_FIXTURE = JSON.stringify([
  {
    name: 'Thomson Marg',
    osm: 'way/1',
    kind: 'Road',
    geometry: {
      type: 'MultiLineString',
      coordinates: [[[77.896, 29.866], [77.897, 29.866]]],
    },
  },
]);

function mapAssetResponse(url: string): { contentType: string; body: string } {
  if (url.endsWith('buildings.json')) return { contentType: 'application/json', body: '[]' };
  if (url.endsWith('map-search.json')) return { contentType: 'application/json', body: MAP_SEARCH_FIXTURE };
  if (url.endsWith('campus.svg')) {
    return {
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path class="campus-boundary" d="M0 0"/><path class="campus-roads" d="M0 0"/><path class="campus-paths" d="M0 0"/><g class="campus-buildings"><path d="M0 0"/></g></svg>',
    };
  }
  return { contentType: 'application/octet-stream', body: 'ok' };
}

async function fulfillMapAsset(route: Route): Promise<void> {
  const { contentType, body } = mapAssetResponse(route.request().url());
  await route.fulfill({ status: 200, contentType, body });
}

test.describe('offline PWA support', () => {
  test.use({ serviceWorkers: 'allow' });

  test('reports Ready offline after caching all campus assets, supports offline Thomson Marg search, serves data files directly, and prompts on update', async ({
    page,
    context,
  }) => {
    await context.route('**/map/**', fulfillMapAsset);

    await page.addInitScript(() => {
      const announcements: string[] = [];
      (window as unknown as { __offlineAnnouncements: string[] }).__offlineAnnouncements = announcements;
      const attach = () => {
        const el = document.querySelector('#offline-status-text');
        if (!el) return;
        const initial = el.textContent ?? '';
        if (initial) announcements.push(initial);
        new MutationObserver(() => {
          const next = el.textContent ?? '';
          if (next) announcements.push(next);
        }).observe(el, { childList: true, characterData: true, subtree: true });
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach, { once: true });
      else attach();
    });

    await page.goto('/');

    // Manifest and icons are linked for installability.
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest\.webmanifest$/);

    // Wait for SW control and verified offline readiness status.
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await expect(page.locator('#offline-status')).toContainText('Ready offline', { timeout: 15_000 });
    await expect(page.locator('#offline-status')).not.toHaveAttribute('role', 'status');
    await expect(page.locator('#offline-status-text')).toHaveAttribute('role', 'status');
    const firstVisitAnnouncements = await page.evaluate(
      () => (window as unknown as { __offlineAnnouncements: string[] }).__offlineAnnouncements,
    );
    expect(firstVisitAnnouncements).toEqual([
      'Saving campus map for offline use…',
      'Campus map: Ready offline',
    ]);

    const cacheCheck = await page.evaluate(async () => {
      const cache = await caches.open('naksha-map-v1');
      const keys = await cache.keys();
      const paths = keys.map((req) => new URL(req.url).pathname);
      return {
        tiles: paths.filter((p) => /\/\d+\/\d+\/\d+\.pbf$/.test(p)).length,
        hasMapSearch: paths.some((p) => p.endsWith('/map-search.json')),
      };
    });
    expect(cacheCheck.tiles).toBe(447);
    expect(cacheCheck.hasMapSearch).toBe(true);

    // Direct data files with extensions (places.geojson, events.json, events.ics) are served as files, not index.html.
    for (const [path, expectedType] of [
      ['/places.geojson', 'application/geo+json'],
      ['/events.json', 'application/json'],
      ['/events.ics', 'text/calendar'],
    ] as const) {
      const res = await page.evaluate(async (p) => {
        const r = await fetch(p);
        return { status: r.status, type: r.headers.get('content-type') ?? '' };
      }, path);
      expect(res.status).toBe(200);
      expect(res.type).toContain(expectedType);
    }

    // Go completely offline and reload the map.
    await context.setOffline(true);
    await page.goto('/');

    // App shell, place search, and first-time Thomson Marg road search all work offline.
    await expect(page.getByRole('heading', { name: 'Naksha' })).toBeVisible();
    await expect(page.locator('#offline-status')).toContainText('Ready offline', { timeout: 15_000 });
    const secondVisitAnnouncements = await page.evaluate(
      () => (window as unknown as { __offlineAnnouncements: string[] }).__offlineAnnouncements,
    );
    expect(secondVisitAnnouncements).toEqual(['Campus map: Ready offline']);
    const search = page.getByRole('combobox', { name: 'Search places' });
    await search.fill('Thomson Marg');
    await expect(page.getByRole('option', { name: /Thomson Marg/i })).toBeVisible();
    await page.getByRole('option', { name: /Thomson Marg/i }).click();

    await search.fill('LHC');
    await page.getByRole('option', { name: /New Lecture Hall Complex/i }).click();
    await expect(page.getByRole('heading', { name: 'New Lecture Hall Complex' })).toBeVisible();

    // QR cards page also works offline.
    await page.goto('/cards.html');
    await expect(page.getByRole('heading', { name: 'QR cards' })).toBeVisible();

    await context.setOffline(false);

    // Navigating to a PR preview subpath (/pr-12/) is NOT hijacked by the root SW navigateFallback.
    const previewResponse = await page.goto('/pr-12/');
    expect(previewResponse?.fromServiceWorker()).toBe(false);

    // Return to root and verify update banner appears when a newer SW registers.
    await page.goto('/');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js?v=2', { scope: './' });
    });

    const banner = page.locator('.offline-update-banner');
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Reload' }).click();
    await expect(banner).toBeHidden();
  });

  test('reports incomplete on failed index request and retry fetches only missing files', async ({ page, context }) => {
    let failSearchIndex = true;
    const requestedAfterFailure = new Map<string, number>();
    let trackingRetry = false;

    await context.route('**/map/**', async (route) => {
      const url = route.request().url();
      const pathname = new URL(url).pathname;
      if (trackingRetry) {
        requestedAfterFailure.set(pathname, (requestedAfterFailure.get(pathname) ?? 0) + 1);
      }
      if (failSearchIndex && pathname.endsWith('/map-search.json')) {
        await route.abort('failed');
        return;
      }
      await fulfillMapAsset(route);
    });

    await page.goto('/');
    await expect(page.locator('#offline-status')).toContainText('incomplete', { timeout: 15_000 });
    const retry = page.locator('#offline-retry');
    await expect(retry).toBeVisible();

    failSearchIndex = false;
    trackingRetry = true;
    await retry.click();

    await expect(page.locator('#offline-status')).toContainText('Ready offline', { timeout: 15_000 });
    expect(requestedAfterFailure.get('/map/map-search.json')).toBe(1);
    expect(requestedAfterFailure.size).toBe(1);
  });

  test('finishes an interrupted download after reloading when connectivity returns', async ({ page, context }) => {
    let failTiles = true;
    await context.route('**/map/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (failTiles && pathname.endsWith('.pbf')) {
        await route.abort('failed');
        return;
      }
      await fulfillMapAsset(route);
    });

    await page.goto('/');
    await expect(page.locator('#offline-status')).toContainText('incomplete', { timeout: 15_000 });

    failTiles = false;
    await page.reload();
    await expect(page.locator('#offline-status')).toContainText('Ready offline', { timeout: 15_000 });
  });

  test('shows offline status and reaches Ready offline in text-only view', async ({ page, context }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (type === 'webgl2') return null;
        return original.apply(this, [type, ...args] as never);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await context.route('**/map/**', fulfillMapAsset);

    await page.goto('/');
    await expect(page.locator('#no-webgl')).toBeVisible();
    await expect(page.locator('#offline-status')).toBeVisible();
    await expect(page.locator('#offline-status')).toContainText('Ready offline', { timeout: 15_000 });
  });

  test('does not count stale cache version as ready and prunes it once current cache is ready', async ({
    page,
    context,
  }) => {
    let failAll = true;
    await context.route('**/map/**', async (route) => {
      if (failAll) {
        await route.abort('failed');
        return;
      }
      await fulfillMapAsset(route);
    });

    await page.goto('/');
    await page.evaluate(async () => {
      const oldCache = await caches.open('naksha-map-old');
      await oldCache.put('/map/map-search.json', new Response('[]', { status: 200 }));
      await oldCache.put('/map/buildings.json', new Response('[]', { status: 200 }));
    });

    await page.reload();
    await expect(page.locator('#offline-status')).toContainText('incomplete', { timeout: 15_000 });

    failAll = false;
    await page.locator('#offline-retry').click();
    await expect(page.locator('#offline-status')).toContainText('Ready offline', { timeout: 15_000 });

    const hasOldCache = await page.evaluate(async () => {
      const keys = await caches.keys();
      return keys.includes('naksha-map-old');
    });
    expect(hasOldCache).toBe(false);
  });
});
