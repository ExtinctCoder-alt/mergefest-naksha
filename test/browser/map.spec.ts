import { readFileSync } from 'node:fs';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { CATEGORIES } from '../../src/categories.ts';
import type { PlaceCollection } from '../../src/places.ts';

const places: PlaceCollection = JSON.parse(readFileSync('data/places.geojson', 'utf8'));
const expected = places.features.map(({ properties: { name, category } }) => ({
  name, color: parseInt(CATEGORIES[category].color.slice(1), 16),
}));

const test = base.extend<{ startOnMap: boolean }>({
  startOnMap: [true, { option: true }],
  page: async ({ page, context, baseURL, startOnMap }, use) => {
    const errors: string[] = [];
    context.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    context.on('weberror', error => errors.push(error.error().message));
    context.on('request', request => {
      if (new URL(request.url()).origin !== baseURL) errors.push(request.url());
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== baseURL) return route.abort();
      // Empty tile probes keep Naksha on the built-in, background-only FALLBACK_STYLE.
      if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
      return route.continue();
    });
    await context.routeWebSocket('**/*', socket => {
      errors.push(socket.url());
      return socket.close();
    });
    if (startOnMap) {
      await page.goto('/');
      await expect(page.locator('.fallback-label')).toHaveCount(expected.length);
    }
    await use(page);
    expect(errors, 'Console errors, uncaught exceptions or off-site requests').toEqual([]);
  },
});

// SBI is closed on the pinned Sunday and opens at 10:00 IST on Monday.
const liveTime = new Date('2026-12-20T05:30:00Z');
const chosenLink = '/?time=2026-12-21T11:00#sbi';

test.describe('mapped building links', () => {
  test.use({ startOnMap: false });

  const ring = [[77.896, 29.866], [77.897, 29.866], [77.897, 29.867], [77.896, 29.866]];
  const blocks = [
    { name: 'Lab Block', osm: 'way/12', geometry: { type: 'Polygon', coordinates: [ring] } },
    { name: 'Lab Block', osm: 'relation/12', geometry: { type: 'MultiPolygon', coordinates: [
      [ring], [ring.map(([x, y]) => [x! + 0.002, y])],
    ] } },
  ];
  const link = '/?date=2026-12-20#building/relation/12';

  test('a copied link reopens the selected namesake after a rename and follows history', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.route('**/buildings.json', route => route.fulfill({ json: blocks }));
    await page.goto('/?date=2026-12-20#sbi');
    await page.locator('#place-search').fill('Lab Block');
    await page.locator('#building-result-relation-12').click();
    await page.getByRole('button', { name: 'Share a link to Lab Block' }).click();
    await expect(page).toHaveURL(link);
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
    await page.goBack();
    const popup = page.locator('.maplibregl-popup');
    await expect(popup).toContainText('State Bank of India');
    await page.goForward();
    await expect(popup.locator('a[href$="/relation/12"]')).toBeVisible();
    await page.route('**/buildings.json', route => route.fulfill({ json: [blocks[0], { ...blocks[1], name: 'New Lab' }] }));
    await page.reload();
    await expect(popup).toContainText('New Lab');
    await popup.locator('.maplibregl-popup-close-button').click();
    await expect(page).toHaveURL('/?date=2026-12-20');
  });

  test('a slow building response cannot replace a newer selection', async ({ page }) => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/buildings.json', async route => {
      await pending;
      await route.fulfill({ json: blocks });
    });
    const requested = page.waitForRequest('**/buildings.json');
    await page.goto(link);
    await requested;
    await page.locator('#place-search').fill('State Bank');
    await page.locator('#place-result-sbi').click();
    const response = page.waitForResponse('**/buildings.json');
    release();
    await response;
    await expect(page).toHaveURL(/#sbi$/);
    await expect(page.locator('.maplibregl-popup')).toContainText('State Bank of India');
  });

  test('search finds mapped buildings after the first load fails', async ({ page }) => {
    let requests = 0;
    await page.route('**/buildings.json', route => route.fulfill({ json: ++requests === 1 ? [] : blocks }));
    await page.goto('/?date=2026-12-20');
    // Search is set up together with the map.
    await expect(page.locator('.maplibregl-canvas')).toBeVisible();
    const search = page.locator('#place-search');
    const failed = page.waitForResponse('**/buildings.json');
    await search.focus();
    await failed;
    await search.fill('Lab Block');
    await expect(page.locator('#building-result-relation-12')).toBeVisible();
    await search.fill('Lab');
    await expect(page.locator('#building-result-relation-12')).toBeVisible();
    expect(requests).toBe(2);
  });

  for (const view of ['map', 'text view']) {
    test(`a starred building survives a reload and a failed building list in the ${view}`, async ({ page }) => {
      let response: unknown = blocks;
      let requests = 0;
      await page.route('**/buildings.json', route => {
        requests++;
        return route.fulfill({ json: response });
      });
      if (view === 'text view') {
        await page.addInitScript(() => {
          const canvas = HTMLCanvasElement.prototype;
          canvas.getContext = new Proxy(canvas.getContext, {
            apply: (get, element, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, element, args),
          });
        });
      }
      const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-pin');
      const starred = page.getByRole('list', { name: 'Starred places' });
      const recent = page.getByRole('list', { name: 'Recent places' });
      await page.goto('/?date=2026-12-20#sbi');
      await expect(recent.getByRole('button', { name: 'State Bank of India' })).toBeVisible();
      expect(requests).toBe(0);

      await page.locator('#place-search').fill('Lab Block');
      await page.locator('#building-result-way-12').click();
      const chip = /^Lab Block, (West|East) building$/;
      await expect(recent.getByRole('button', { name: chip })).toBeVisible();
      await details.getByRole('button', { name: /^Add Lab Block, .* to starred$/ }).press('Enter');
      await expect(starred.getByRole('button', { name: chip })).toBeVisible();

      // An empty list counts as a failed load.
      response = [];
      await page.goto('/?date=2026-12-21');
      await starred.getByRole('button', { name: chip }).click();
      await expect(page.locator('#place-notice')).toContainText('Could not load the building list');
      await expect(starred.getByRole('button', { name: chip })).toBeVisible();

      response = [{ ...blocks[0], name: 'New Lab' }];
      await page.goto('/?date=2026-12-20');
      const renamed = starred.getByRole('button', { name: 'New Lab', exact: true });
      await renamed.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/?date=2026-12-20#building/way/12');
      await expect(details).toContainText('New Lab');
      await expect(details.getByRole('button', { name: 'Remove New Lab from starred' })).toBeVisible();
      if (view === 'map') {
        await page.keyboard.press('Escape');
        await expect(renamed).toBeFocused();
      }

      response = [blocks[1]];
      await page.goto('/?date=2026-12-21');
      await expect(starred).toBeHidden();
      await expect(recent.getByRole('button', { name: 'State Bank of India' })).toBeVisible();
    });
  }

  test('directory entries work without the index and missing buildings leave search usable', async ({ page }) => {
    let requests = 0;
    await page.route('**/buildings.json', route => route.fulfill({ json: ++requests === 1 ? [] : blocks }));
    await page.goto('/#building/way/289730185');
    await expect(page.locator('.maplibregl-popup')).toContainText('Library');
    expect(requests).toBe(0);
    await page.goto(link);
    await expect(page.locator('#place-notice')).toContainText('Could not load');
    await page.goto('/#building/way/99');
    await expect(page.locator('#place-notice')).toContainText('could not be found');
    await page.locator('#place-search').fill('State Bank');
    await page.locator('#place-result-sbi').click();
    await expect(page.locator('#place-notice')).toBeHidden();
    await expect(page).toHaveURL(/#sbi$/);
  });

  test('the text directory can open, close and restore a building without WebGL', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
        apply: (get, canvas, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, canvas, args),
      });
    });
    await page.route('**/buildings.json', route => route.fulfill({ json: blocks }));
    await page.goto(link);
    const card = page.locator('#no-webgl-pin');
    await expect(card.locator('a[href$="/relation/12"]')).toBeVisible();
    await card.getByRole('button', { name: 'Close' }).click();
    await expect(card).toBeHidden();
    await expect(page).toHaveURL('/?date=2026-12-20');
    await page.locator('#place-search').fill('Lab Block');
    await page.locator('#building-result-way-12').click();
    await expect(page).toHaveURL(/#building\/way\/12$/);
    await expect(card.getByRole('button', { name: 'Share a link to Lab Block' })).toBeVisible();
    await page.goBack();
    await expect(card).toBeHidden();
    await page.goBack();
    await expect(card.locator('a[href$="/relation/12"]')).toBeVisible();
  });
});

test.describe('opening hours without WebGL2', () => {
  test.use({ startOnMap: false });

  test('a chosen-time link filters the directory and reset restores live hours', async ({ page }) => {
    await page.addInitScript(() => {
      const canvas = HTMLCanvasElement.prototype;
      canvas.getContext = new Proxy(canvas.getContext, {
        apply: (getContext, element, args) =>
          args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
      });
    });
    await page.clock.setFixedTime(liveTime);
    await page.goto(chosenLink);
    const directory = page.locator('#no-webgl');
    const bankRow = directory.locator('#places-list').getByRole('button', {
      name: 'State Bank of India', exact: true, includeHidden: true,
    });
    const details = directory.locator('#no-webgl-place-details');
    const hours = details.locator('.place-hours');
    const firstDay = details.locator('tr[aria-current="date"] th');
    const categories = directory.locator('#text-category-filters');
    await expect(page.locator('#open-at-banner')).toContainText('Previewing');
    await expect(bankRow).toBeVisible();
    await expect(directory.getByRole('button', { name: 'Rajendra Bhawan', exact: true })).toHaveCount(0);
    await expect(hours).toHaveAttribute('data-state', 'open');
    await details.getByText('Weekly hours', { exact: true }).click();
    await expect(firstDay).toHaveText(/Mon/);

    await categories.getByRole('checkbox', { name: 'Services' }).uncheck();
    await expect(bankRow).toBeHidden();
    await expect(details).toContainText('The Services category is hidden by your filters.');
    await expect(hours).toHaveAttribute('data-state', 'open');
    await categories.getByRole('checkbox', { name: 'Services' }).check();

    // Keep the same place in both entries to exercise time-only navigation.
    await page.evaluate(() => history.pushState(history.state, '', location.href));
    const openAt = page.getByRole('button', { name: 'Open at…' });
    await openAt.focus();
    await page.keyboard.press('Enter');
    const input = page.getByLabel('Date & time (IST)');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('2026-12-21T11:00');
    await input.fill('2026-12-21T17:30');
    await page.getByRole('button', { name: 'Apply', exact: true }).press('Enter');
    await expect(bankRow).toBeHidden();
    await expect(details).toContainText('This place has no matching opening hours for the selected time.');
    await expect(hours).toHaveAttribute('data-state', 'closed');
    await expect(firstDay).toHaveText(/Mon/);

    await openAt.click();
    await input.fill('2026-12-22T10:30');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(firstDay).toHaveText(/Tue/);

    await page.getByRole('button', { name: 'Reset to now' }).click();
    // Changing a category above put the choice in the link.
    await expect(page).toHaveURL(/\/\?categories=all#sbi$/);
    await expect(page.locator('#open-at-banner')).toBeHidden();
    await expect(bankRow).toBeVisible();
    await expect(hours).toHaveAttribute('data-state', 'closed');
    await expect(firstDay).toHaveText(/Sun/);
    await expect(details.getByText('This place has no matching opening hours for the selected time.')).toBeHidden();

    await page.goBack();
    await expect(page.locator('#open-at-banner')).toContainText('11:00');
    await expect(hours).toHaveAttribute('data-state', 'open');
    await expect(firstDay).toHaveText(/Mon/);
    await page.goForward();
    await expect(page.locator('#open-at-banner')).toBeHidden();
    await expect(hours).toHaveAttribute('data-state', 'closed');
    await expect(firstDay).toHaveText(/Sun/);

    await page.goto('/?time=2026-12-21T17:30#sbi');
    await expect(bankRow).toBeHidden();
    await expect(details.getByRole('heading', { name: 'State Bank of India' })).toBeVisible();
    await expect(details).toContainText('This place has no matching opening hours for the selected time.');
  });
});

test('the popup weekly hours follow the selected date and reset to today', async ({ page }) => {
  await page.clock.setFixedTime(liveTime);
  await page.goto(chosenLink);
  const popup = page.locator('.maplibregl-popup');
  await popup.getByText('Weekly hours', { exact: true }).click();
  const firstDay = popup.locator('tr[aria-current="date"] th');
  await expect(firstDay).toHaveText(/Mon/);

  await page.getByRole('button', { name: 'Open at…' }).click();
  await page.getByLabel('Date & time (IST)').fill('2026-12-22T10:30');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(firstDay).toHaveText(/Tue/);

  await page.getByRole('button', { name: 'Reset to now' }).click();
  await expect(firstDay).toHaveText(/Sun/);
});

test('the map recovers the time last applied in the text directory', async ({ page }) => {
  await page.clock.setFixedTime(liveTime);
  await page.goto(chosenLink);
  const bankLabel = page.locator('.fallback-label').filter({ hasText: 'State Bank of India' });
  // Label placement can hide a place that still passes the hours filter.
  await expect(bankLabel).toHaveCount(1);
  const canvas = page.locator('.maplibregl-canvas');
  const context = await canvas.evaluateHandle((element: HTMLCanvasElement) =>
    element.getContext('webgl2')?.getExtension('WEBGL_lose_context'));
  await context.evaluate(extension => extension!.loseContext());

  const directory = page.locator('#no-webgl');
  await expect(directory).toBeVisible();
  await expect(directory.locator('.place-hours')).toHaveAttribute('data-state', 'open');
  await page.getByRole('button', { name: 'Open at…' }).click();
  await page.getByLabel('Date & time (IST)').fill('2026-12-21T17:30');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(directory.locator('.place-hours')).toHaveAttribute('data-state', 'closed');

  await context.evaluate(extension => extension!.restoreContext());
  await expect(directory).toBeHidden();
  await expect(bankLabel).toHaveCount(0);
  await expect(page.locator('.maplibregl-popup .place-hours')).toHaveAttribute('data-state', 'closed');
  await expect(page).toHaveURL(/time=2026-12-21T17%3A30#sbi$/);
});

// Labels are anchored at the dots and translated into free space. Hide overlays for
// the colour sample, since a wider toolbar can cover a dot on some systems.
async function drawnDots(page: Page, places: typeof expected) {
  const png = (await page.screenshot({
    style: '.fallback-label, .map-tools, .legend-card, .maplibregl-control-container { visibility: hidden !important; }',
  })).toString('base64');
  return page.locator('.fallback-label').evaluateAll(async (labels: HTMLElement[], { png, places }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const dots = [];
    for (const label of labels) {
      const place = places.find(p => p.name === label.textContent);
      if (!place) continue;
      const origin = label.offsetParent!.getBoundingClientRect();
      const x = Math.round(origin.left + label.offsetLeft);
      const y = Math.round(origin.top + label.offsetTop);
      const pixels = ctx.getImageData(x - 5, y - 5, 11, 11).data;
      for (let i = 0; i < pixels.length; i += 4) {
        const rgb = (pixels[i]! << 16) | (pixels[i + 1]! << 8) | pixels[i + 2]!;
        if (rgb === place.color) {
          dots.push({ name: place.name, x, y });
          break;
        }
      }
    }
    return dots;
  }, { png, places });
}

async function waitForDots(page: Page, places: typeof expected) {
  let dots: Awaited<ReturnType<typeof drawnDots>> = [];
  await expect.poll(async () => {
    dots = await drawnDots(page, places);
    return dots.map(dot => dot.name).sort();
  }).toEqual(places.map(place => place.name).sort());
  return dots;
}

// A fixed dismissal point can become a place when new dots are added.
async function emptyMapPoint(canvas: Locator) {
  return canvas.evaluate(element => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const dots = Array.from(document.querySelectorAll<HTMLElement>('.fallback-label'), label => ({
      x: label.offsetLeft, y: label.offsetTop,
    }));
    const gap = 32;
    for (let y = height - gap; y >= gap; y -= gap) {
      for (let x = gap; x <= width - gap; x += gap) {
        const px = left + x;
        const py = top + y;
        if (document.elementFromPoint(px, py) !== element) continue;
        const nearPlace = dots.some(dot => Math.abs(x - dot.x) <= gap && Math.abs(y - dot.y) <= gap);
        if (!nearPlace) return { x, y };
      }
    }
    throw new Error('No empty canvas space to dismiss the popup');
  });
}

test.describe('campus overview', () => {
  test.use({ viewport: { width: 1920, height: 1200 } });
  test('draws every place in its category colour', async ({ page }) => {
    expect(expected.length).toBeGreaterThan(0);
    await waitForDots(page, expected);
  });
});

for (const width of [1280, 360]) {
  test.describe(`at ${width}px`, () => {
    const phone = width === 360;
    test.use({ viewport: { width, height: 740 }, hasTouch: phone, isMobile: phone });
    test('opens the right popup from a dot and closes it on the map', async ({ page }) => {
      const target = expected.find(place => place.name === 'Swimming Pool')!;
      const canvas = page.locator('.maplibregl-canvas');
      const press = phone ? 'tap' : 'click';
      const [dot] = await waitForDots(page, [target]);
      await canvas[press]({ position: dot! });
      const popup = page.locator('.maplibregl-popup');
      await expect(popup.getByRole('heading')).toHaveText(target.name);
      await expect(popup).toBeInViewport({ ratio: 1 });
      await canvas[press]({ position: await emptyMapPoint(canvas) });
      await expect(popup).toHaveCount(0);
    });
  });
}

test.describe('room directions on a phone', () => {
  test.use({ startOnMap: false, viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

  test('shows the full New LHC result and opens the APJ ground floor', async ({ page }) => {
    await page.goto('/');
    await page.locator('#place-search').fill('New LHC 005');
    const result = page.getByRole('option', { name: /005.*A\.P\.J\. Abdul Kalam Block/ });
    await expect(result).toBeVisible();
    expect(await result.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await result.tap();
    const panel = page.getByRole('dialog', { name: 'A.P.J. Abdul Kalam Block' });
    await expect(panel.locator('h3')).toHaveText('005 · Ground floor (0)');
    await expect(panel.locator('svg .selected')).toHaveText('005');
    await expect(panel.locator('svg .courtyard')).toBeVisible();
    await expect(panel.locator('svg .room-pointer')).toBeVisible();
    await expect(panel).toContainText('Nearest entrance: APJ gate');
    await expect(panel).toContainText('Room 005 is at the start');
  });

  for (const textOnly of [false, true]) {
    test(`loads only the requested room data in ${textOnly ? 'text' : 'map'} view`, async ({ page }) => {
      if (textOnly) await page.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        canvas.getContext = new Proxy(canvas.getContext, {
          apply: (get, el, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, el, args),
        });
      });
      const requests: string[] = [];
      await page.route('**/indoor/**', route => {
        const path = new URL(route.request().url()).pathname;
        requests.push(path);
        if (path === '/indoor/rooms.json') return route.fulfill({ json: [
          { building: 'sample-hall', name: 'Sample Hall', buildingAliases: ['SH'], id: 'b', label: '101', aliases: ['Demo 101'], floorLabel: 'First floor' },
        ] });
        return route.fulfill({ path: 'test/fixtures/sample-hall.json' });
      });
      await page.goto('/');
      const input = page.locator('#place-search');
      await input.fill('LHC');
      await expect(page.locator('#place-search-results')).toContainText('Gargi Block');
      await input.fill('New LHC');
      await expect(page.locator('#place-search-results')).toContainText('A.P.J. Abdul Kalam Block');
      expect(requests).toEqual([]);
      await input.fill(textOnly ? 'Sample Hall 101' : 'SH 101');
      const room = page.getByRole('option', { name: /Sample Hall/ });
      await expect(room).toBeVisible();
      expect(requests).toEqual(['/indoor/rooms.json']);
      await room.tap();
      const panel = page.getByRole('dialog', { name: 'Sample Hall' });
      await expect(panel).toContainText('101 · First floor');
      await expect(panel).toContainText('West gate');
      await expect(panel).toContainText('No toilet on this floor');
      await expect(panel.locator('svg .selected')).toHaveText('101');
      await panel.getByRole('button', { name: 'Ground floor' }).tap();
      await expect(panel.getByRole('button', { name: 'G01' })).toBeVisible();
      await expect(panel.locator('svg')).toContainText('West gate');
      await expect(panel).not.toContainText('No toilet on this floor');
      await panel.getByRole('button', { name: 'First floor' }).press('Enter');
      await expect(panel.locator('svg .selected')).toHaveText('101');
      await page.keyboard.press('Escape');
      await expect(input).toBeFocused();
      expect(requests).toEqual(['/indoor/rooms.json', '/indoor/sample-hall.json']);
    });
  }
});

test.describe('named map features on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  test('open a road by keyboard and a shop by touch with one search request', async ({ page }) => {
    let requests = 0;
    await page.route('**/map/map-search.json', route => {
      requests++;
      return route.fulfill({ json: [
        { name: 'Campus Road', osm: 'way/10', kind: 'Road',
          geometry: { type: 'MultiLineString', coordinates: [[[77.895, 29.866], [77.897, 29.866]]] } },
        { name: 'Campus Shop', osm: 'node/20', kind: 'Landmark',
          geometry: { type: 'Point', coordinates: [77.896, 29.866] } },
      ] });
    });
    const input = page.locator('#place-search');
    const group = page.getByRole('group', { name: 'Roads, paths and landmarks' });
    const popup = page.locator('.maplibregl-popup');
    await input.focus();
    expect(requests).toBe(0);
    await input.fill('Campus Road');
    await expect(group).toContainText('Campus Road');
    await input.press('ArrowUp');
    await input.press('Enter');
    await expect(popup.locator('a.place-osm')).toHaveAttribute('href', 'https://www.openstreetmap.org/way/10');
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await input.fill('Campus Shop');
    await group.getByRole('option', { name: /Campus Shop/ }).tap();
    await expect(popup.locator('a.place-osm')).toHaveAttribute('href', 'https://www.openstreetmap.org/node/20');
    expect(requests).toBe(1);
  });
});

test('a failed room index retries only on a new search and caches success', async ({ page }) => {
  let attempts = 0;
  await page.route('**/indoor/rooms.json', route => {
    attempts++;
    if (attempts === 1) return route.fulfill({ body: 'incomplete response' });
    return route.fulfill({ json: [
      { building: 'sample-hall', name: 'Sample Hall', buildingAliases: ['SH'], id: 'b', label: '101',
        aliases: ['Demo 101'], floorLabel: 'First floor' },
    ] });
  });
  const input = page.locator('#place-search');
  await input.fill('SH 101');
  await expect(page.locator('#place-search-status')).toContainText('Room search unavailable');
  expect(attempts).toBe(1);
  await input.fill('Demo 101');
  const option = page.getByRole('option', { name: /Sample Hall/ });
  await expect(option).toBeVisible();
  await input.fill('Sample Hall 101');
  await expect(option).toBeVisible();
  expect(attempts).toBe(2);
});

for (const view of ['search', 'list']) {
  test(`Open now updates the visible ${view} at closing time`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-21T15:59:50+05:30') });
    await page.reload();
    await page.locator('#open-now-toggle').click();
    const input = page.locator('#place-search');
    const list = page.locator('#place-list .place-list-body');
    if (view === 'search') await input.fill('State Bank');
    else {
      await page.locator('#place-list-button').click();
      await list.locator('[data-place-id="central-library"]').focus();
    }
    const results = view === 'search' ? page.locator('#place-search-results') : list;
    await expect(results).toContainText('State Bank');
    const scroll = await results.evaluate(el => (el.scrollTop = 30, el.scrollTop));
    await page.clock.fastForward(25_000);
    await expect(results).not.toContainText('State Bank');
    expect(await results.evaluate(el => el.scrollTop)).toBe(scroll);
    if (view === 'search') {
      await expect(input).toBeFocused();
      await expect(input).toHaveValue('State Bank');
      await expect(page.locator('#place-search-status')).toHaveText('No matching places.');
    } else {
      await expect(list.locator('[data-place-id="central-library"]')).toBeFocused();
    }
  });
}

test('Open now adds newly open matches without retyping', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T09:59:50+05:30') });
  await page.reload();
  // Until the map is there, the search box isn't listening.
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await page.locator('#open-now-toggle').click();
  await page.locator('#place-search').fill('State Bank');
  const results = page.locator('#place-search-results');
  await expect(results).not.toContainText('State Bank');
  await page.clock.fastForward(25_000);
  await expect(results).toContainText('State Bank');
});

test('Back and Forward restore the preview clock, including live entries', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T09:00:00+05:30'));
  await page.goto('/?time=2026-12-21T10:00#sbi');
  const banner = page.locator('#open-at-banner');
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toContainText('Open · closes');
  await page.locator('#place-list-button').click();
  await page.locator('#place-list [data-place-id="central-library"]').click();
  await expect(page).toHaveURL(/#central-library$/);
  await page.locator('#open-at-button').click();
  await page.locator('#open-at-input').fill('2026-12-21T23:00');
  await page.locator('#open-at-apply').click();
  await expect(banner).toContainText('23:00');
  await page.goBack();
  await expect(banner).toContainText('10:00');
  await expect(popup).toContainText('Open · closes');
  await page.goForward();
  await expect(banner).toContainText('23:00');
  await expect(popup).toContainText('Central Library');
  await page.locator('#open-at-reset').click();
  await page.goBack();
  await expect(banner).toContainText('10:00');
  await page.goForward();
  await expect(banner).toBeHidden();
});

test.describe('recent places', () => {
  test.use({ startOnMap: false });

  test('cleared recents stay empty across filters until a place is opened again', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-21T11:00:00+05:30'));
    await page.goto('/#sbi');
    const popup = page.locator('.maplibregl-popup');
    const recent = () => page.evaluate(() => JSON.parse(localStorage.getItem('naksha.saved-places.v1')!).recent);
    const expectCleared = async () => {
      await expect(popup).toContainText('State Bank of India');
      await expect(page.locator('#saved-places')).toBeHidden();
      expect(await recent()).toEqual([]);
    };

    await expect(popup).toContainText('State Bank of India');
    expect(await recent()).toEqual(['sbi']);
    await page.getByRole('button', { name: 'Clear recent places' }).click();
    await expectCleared();
    await page.locator('#open-now-toggle').click();
    await expectCleared();
    await page.locator('#open-at-button').click();
    await page.locator('#open-at-input').fill('2026-12-21T12:00');
    await page.locator('#open-at-apply').click();
    await expectCleared();
    await page.locator('#open-at-reset').click();
    await expectCleared();
    await page.getByRole('checkbox', { name: /^Sports,/ }).uncheck();
    await expectCleared();

    await popup.locator('.maplibregl-popup-close-button').click();
    await page.reload();
    expect(await recent()).toEqual([]);
    await page.locator('#place-list-button').click();
    await page.locator('#place-list [data-place-id="sbi"]').click();
    await expect(popup).toContainText('State Bank of India');
    expect(await recent()).toEqual(['sbi']);
  });
});

test.describe('dismissed search results', () => {
  test.use({ startOnMap: false });

  test('Open now keeps dismissed search results closed across filter and timer updates', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T11:00:00+05:30') });
  await page.goto('/');
  // Until the map is there, the search box isn't listening.
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  const input = page.locator('#place-search');
  const results = page.locator('#place-search-results');
  const toggle = page.locator('#open-now-toggle');
  await input.fill('State Bank');
  await expect(results).toContainText('State Bank');
  await input.press('Escape');
  await expect(results).toBeHidden();

  await toggle.click();
  await expect(toggle).toBeFocused();
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(results).toBeHidden();
  await page.clock.fastForward(25_000);
  await expect(results).toBeHidden();
  await expect(input).toHaveValue('State Bank');
  await input.press('ArrowDown');
  await expect(results).toBeVisible();
  await expect(input).toHaveAttribute('aria-expanded', 'true');
});

});

test('desktop toolbar collapses into compact search bar, persists across reloads, and keeps popups clear', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();

  const tools = page.locator('.map-tools');
  const titlePanel = page.locator('#title-panel');
  const moreButton = page.locator('#more-button');
  const searchInput = page.locator('#place-search');
  const popup = page.locator('.maplibregl-popup');

  const expectPopupClearOfTools = async () => {
    await expect(popup).toBeVisible();
    const popupBox = (await popup.boundingBox())!;
    const toolsBox = (await tools.boundingBox())!;
    const overlaps =
      popupBox.x < toolsBox.x + toolsBox.width &&
      popupBox.x + popupBox.width > toolsBox.x &&
      popupBox.y < toolsBox.y + toolsBox.height &&
      popupBox.y + popupBox.height > toolsBox.y;
    expect(overlaps).toBe(false);
  };

  // 1. Starts expanded on desktop; opening a popup keeps clear of the expanded card
  await expect(titlePanel).toBeVisible();
  await expect(moreButton).toBeVisible();
  await expect(moreButton).toHaveAttribute('aria-expanded', 'true');
  const expandedBox = (await tools.boundingBox())!;

  await page.locator('#place-list-button').click();
  await page.locator('#place-list [data-place-id="central-library"]').click();
  await expectPopupClearOfTools();
  await popup.locator('.maplibregl-popup-close-button').click();
  await expect(popup).toBeHidden();

  // 2. Collapse via More button -> search stays visible, height shrinks, and picking a place via search stays clear
  await moreButton.click();
  await expect(titlePanel).toBeHidden();
  await expect(searchInput).toBeVisible();
  await expect(moreButton).toHaveAttribute('aria-expanded', 'false');
  const collapsedBox = (await tools.boundingBox())!;
  expect(collapsedBox.height).toBeLessThan(expandedBox.height);

  await searchInput.fill('Central Library');
  await page.locator('#place-search-results [role="option"]').first().click();
  await expectPopupClearOfTools();
  await popup.locator('.maplibregl-popup-close-button').click();

  // 3. Reload persists collapsed state even with a deep-linked place hash
  await page.goto('/#sbi');
  await expect(titlePanel).toBeHidden();
  await expect(moreButton).toHaveAttribute('aria-expanded', 'false');
  await expectPopupClearOfTools();
  await popup.locator('.maplibregl-popup-close-button').click();

  // 4. Expand back on desktop and verify reload keeps it expanded
  await moreButton.click();
  await expect(titlePanel).toBeVisible();
  await expect(moreButton).toHaveAttribute('aria-expanded', 'true');
  await page.reload();
  await expect(titlePanel).toBeVisible();
  await expect(moreButton).toHaveAttribute('aria-expanded', 'true');
});

test.describe('browse rooms and floors from popup and details card', () => {
  test.use({ startOnMap: false });

  for (const textOnly of [false, true]) {
    test(`lazy-loads index on open and browses floors in ${textOnly ? 'text' : 'map'} view`, async ({ page }) => {
      if (textOnly) await page.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        canvas.getContext = new Proxy(canvas.getContext, {
          apply: (get, el, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, el, args),
        });
      });
      const requests: string[] = [];
      await page.route('**/indoor/**', route => {
        const path = new URL(route.request().url()).pathname;
        requests.push(path);
        if (path === '/indoor/rooms.json') {
          return route.fulfill({ json: [
            { building: 'apj-abdul-kalam-block', name: 'A.P.J. Abdul Kalam Block', id: 'a', label: 'G01', aliases: [], floorLabel: 'Ground floor' },
          ] });
        }
        return route.fulfill({ path: 'test/fixtures/sample-hall.json' });
      });

      await page.goto('/');
      await expect(page.locator('#place-search')).toBeVisible();
      expect(requests).toEqual([]);

      const container = textOnly ? page.locator('#no-webgl-place-details') : page.locator('.maplibregl-popup');

      // Place without indoor data loads rooms.json once and shows no button.
      await page.locator('#place-search').fill('State Bank');
      await page.locator('#place-result-sbi').click();
      await expect(container).toContainText('State Bank of India');
      await expect.poll(() => requests).toEqual(['/indoor/rooms.json']);
      await expect(container.getByRole('button', { name: 'Rooms & floors' })).toHaveCount(0);

      // Place with indoor data shows the button without fetching its building file yet.
      await page.locator('#place-search').fill('A.P.J. Abdul Kalam Block');
      await page.locator('#place-result-apj-abdul-kalam-block').click();
      const roomsButton = container.getByRole('button', { name: 'Rooms & floors' });
      await expect(roomsButton).toBeVisible();
      expect(requests).toEqual(['/indoor/rooms.json']);

      // Keyboard activation opens the first floor unselected and Escape restores focus.
      await roomsButton.focus();
      await page.keyboard.press('Enter');
      const panel = page.getByRole('dialog', { name: 'A.P.J. Abdul Kalam Block' });
      await expect(panel.locator('h3')).toHaveText('Ground floor');
      await expect(panel).toContainText('Choose a room for directions.');
      await expect(panel.getByRole('button', { name: 'Ground floor' })).toHaveAttribute('aria-pressed', 'true');
      await expect(panel.getByRole('button', { name: 'G01' })).toHaveAttribute('aria-pressed', 'false');
      expect(requests).toEqual(['/indoor/rooms.json', '/indoor/apj-abdul-kalam-block.json']);

      await panel.getByRole('button', { name: 'G01' }).click();
      await expect(panel.locator('h3')).toHaveText('G01 · Ground floor');
      await panel.getByRole('button', { name: 'First floor' }).click();
      await expect(panel.locator('h3')).toHaveText('First floor');
      await expect(panel).toContainText('No toilet on this floor');

      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(container).toBeVisible();
      await expect(roomsButton).toBeFocused();
    });
  }

  test('hides the button when rooms.json fails and retries on the next open', async ({ page }) => {
    let attempts = 0;
    await page.route('**/indoor/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/indoor/rooms.json') {
        attempts++;
        if (attempts === 1) return route.fulfill({ body: 'invalid json' });
        return route.fulfill({ json: [
          { building: 'apj-abdul-kalam-block', name: 'A.P.J. Abdul Kalam Block', id: 'a', label: 'G01', aliases: [], floorLabel: 'Ground floor' },
        ] });
      }
      return route.fulfill({ path: 'test/fixtures/sample-hall.json' });
    });

    await page.goto('/#apj-abdul-kalam-block');
    const popup = page.locator('.maplibregl-popup');
    await expect(popup).toContainText('A.P.J. Abdul Kalam Block');
    await expect.poll(() => attempts).toBe(1);
    await expect(popup.getByRole('button', { name: 'Rooms & floors' })).toHaveCount(0);

    await popup.locator('.maplibregl-popup-close-button').click();
    await page.locator('#place-search').fill('A.P.J. Abdul Kalam Block');
    await page.locator('#place-result-apj-abdul-kalam-block').click();
    await expect.poll(() => attempts).toBe(2);
    await expect(popup.getByRole('button', { name: 'Rooms & floors' })).toBeVisible();
  });

  for (const viewport of [{ width: 360, height: 740 }, { width: 740, height: 360 }]) {
    test(`keeps popup usable at ${viewport.width}x${viewport.height} with Rooms & floors and Weekly hours open`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.route('**/indoor/**', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/indoor/rooms.json') {
          return route.fulfill({ json: [
            { building: 'sbi', name: 'State Bank of India', id: 'a', label: 'G01', aliases: [], floorLabel: 'Ground floor' },
          ] });
        }
        return route.fulfill({ path: 'test/fixtures/sample-hall.json' });
      });

      await page.goto('/#sbi');
      const popup = page.locator('.maplibregl-popup');
      const content = popup.locator('.maplibregl-popup-content');
      const roomsButton = popup.getByRole('button', { name: 'Rooms & floors' });
      await expect(roomsButton).toBeVisible();
      await popup.getByText('Weekly hours', { exact: true }).click();
      await expect(popup.locator('.weekly-hours')).toHaveAttribute('open', '');

      // Opening Weekly hours triggers keepPopupClear in requestAnimationFrame; poll until it settles.
      await expect.poll(() => content.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const btn = el.querySelector('.place-rooms-button')!.getBoundingClientRect();
        return {
          fitsX: el.scrollWidth <= el.clientWidth + 1 && rect.left >= -1 && rect.right <= window.innerWidth + 1,
          fitsY: rect.top >= -1 && rect.bottom <= window.innerHeight + 1,
          buttonVisible: btn.width > 0 && btn.height > 0,
        };
      })).toEqual({ fitsX: true, fitsY: true, buttonVisible: true });

      await roomsButton.scrollIntoViewIfNeeded();
      await roomsButton.click();
      const panel = page.getByRole('dialog', { name: 'State Bank of India' });
      await expect(panel.locator('h3')).toHaveText('Ground floor');
      await panel.getByRole('button', { name: 'Close' }).click();
      await expect(roomsButton).toBeFocused();
    });
  }
});

test('wheel scrolling inside a tall popup scrolls to the bottom without zooming the map', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#central-library');

  const popup = page.locator('.maplibregl-popup');
  const content = popup.locator('.maplibregl-popup-content');
  const closeButton = popup.locator('.maplibregl-popup-close-button');
  const scaleBar = page.locator('.maplibregl-ctrl-scale');
  await expect(popup).toContainText('Mahatma Gandhi Central Library');

  await popup.getByText('Weekly hours', { exact: true }).click();
  await popup.getByText('Nearby', { exact: true }).click();

  // Only one scroll container (.maplibregl-popup-content) should scroll, not a nested .place box
  const placeOverflow = await popup.locator('.place').evaluate((el) => getComputedStyle(el).overflowY);
  expect(placeOverflow).toBe('visible');

  const initialScale = (await scaleBar.textContent()) ?? '';
  expect(initialScale.length).toBeGreaterThan(0);

  const box = (await content.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 240);
  }

  const scrolled = await content.evaluate((el) => el.scrollTop);
  expect(scrolled).toBeGreaterThan(0);

  const reportLink = popup.locator('.place-report');
  const reportBox = (await reportLink.boundingBox())!;
  const contentBox = (await content.boundingBox())!;
  expect(reportBox.y + reportBox.height).toBeLessThanOrEqual(contentBox.y + contentBox.height + 2);

  // Close button remains sticky at the top of the scrolled popup
  await expect(closeButton).toBeVisible();
  const closeBox = (await closeButton.boundingBox())!;
  expect(closeBox.y).toBeGreaterThanOrEqual(contentBox.y - 1);
  expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(contentBox.y + contentBox.height);

  // Scale bar text did not change while wheel-scrolling inside the popup
  expect((await scaleBar.textContent()) ?? '').toBe(initialScale);

  // Portrait phones (360x740 and 320x568): no horizontal overflow with Nearby open, and close button stays sticky when scrolled
  await page.evaluate(() => localStorage.clear());
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/#central-library');
  await expect(popup).toContainText('Mahatma Gandhi Central Library');
  await popup.getByText('Weekly hours', { exact: true }).click();
  await popup.getByText('Nearby', { exact: true }).click();
  await expect.poll(() => content.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/#central-library');
  await expect(popup).toContainText('Mahatma Gandhi Central Library');
  await popup.getByText('Weekly hours', { exact: true }).click();
  await popup.getByText('Nearby', { exact: true }).click();
  await expect.poll(() => content.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect.poll(() => content.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  })).toBeGreaterThan(0);
  await expect(closeButton).toBeVisible();
  const portraitContentBox = (await content.boundingBox())!;
  const portraitCloseBox = (await closeButton.boundingBox())!;
  expect(portraitCloseBox.y).toBeGreaterThanOrEqual(portraitContentBox.y - 1);
  expect(portraitCloseBox.y + portraitCloseBox.height).toBeLessThanOrEqual(
    portraitContentBox.y + portraitContentBox.height,
  );

  // Landscape phone (740x360): bottom of popup stays inside the 360px screen and scrolling reaches the bottom link
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto('/#central-library');
  await expect(popup).toContainText('Mahatma Gandhi Central Library');
  await popup.getByText('Weekly hours', { exact: true }).click();
  await expect.poll(() => content.evaluate((el) => el.getBoundingClientRect().bottom <= 360)).toBe(true);
  const landscapeBox = (await content.boundingBox())!;
  await expect.poll(() => content.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  })).toBeGreaterThan(0);
  const landscapeReportBox = (await reportLink.boundingBox())!;
  expect(landscapeReportBox.y + landscapeReportBox.height).toBeLessThanOrEqual(360);
  await expect(closeButton).toBeVisible();
  const landscapeCloseBox = (await closeButton.boundingBox())!;
  expect(landscapeCloseBox.y).toBeGreaterThanOrEqual(landscapeBox.y - 1);
});

for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 640 }, { width: 740, height: 360 }]) {
  test.describe(`popup on a ${viewport.width}x${viewport.height} phone`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    for (const id of ['central-library', 'govind-bhawan', 'convocation-hall', 'main-building']) {
      test(`${id} opens with its whole popup on screen`, async ({ page }) => {
        await page.goto(`/#${id}`);
        const content = page.locator('.maplibregl-popup-content');
        await expect(content).toBeVisible();
        await expect.poll(() => content.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth;
        })).toBe(true);
        // Nothing may sit on top of the close button.
        await page.locator('.maplibregl-popup-close-button').click({ trial: true });
      });
    }
  });
}

test('search results say whether a place is open and keep up with the time', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T23:59:00+05:30') });
  await page.goto('/');
  await page.getByRole('combobox', { name: /search/i }).fill('central library');
  const status = page.getByRole('option', { name: /Mahatma Gandhi Central Library/ }).locator('em[data-state]');

  await expect(status).toHaveAttribute('data-state', 'open');
  // On a narrow phone the status goes below the name instead of squeezing it.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole('combobox', { name: /search/i }).fill('state bank');
  const bank = page.getByRole('option', { name: /State Bank of India/ });
  expect((await bank.boundingBox())!.height).toBeLessThan(80);
  await page.getByRole('combobox', { name: /search/i }).fill('central library');
  await page.clock.fastForward('02:00');

  await expect(status).toHaveAttribute('data-state', 'closed');
});

test.describe('category choice in the link', () => {
  const box = (page: import('@playwright/test').Page, name: string) =>
    page.getByRole('checkbox', { name: new RegExp(`^${name}, `) });
  const categories = (page: import('@playwright/test').Page) => new URL(page.url()).searchParams.get('categories');

  test('follows the checkboxes and keeps the rest of the address', async ({ page }) => {
    await page.goto('/?time=2026-12-24T10:00#central-library');
    const entries = await page.evaluate(() => history.length);

    await box(page, 'Sports').uncheck();

    await expect.poll(() => categories(page)).toContain('academic');
    expect(categories(page)).not.toContain('sports');
    expect(new URL(page.url()).searchParams.get('time')).toBe('2026-12-24T10:00');
    expect(new URL(page.url()).hash).toBe('#central-library');
    expect(await page.evaluate(() => history.length)).toBe(entries);
  });

  test('opens a shared choice without saving it over your own', async ({ page }) => {
    await page.goto('/?categories=food');
    await expect(box(page, 'Food')).toBeChecked();
    await expect(box(page, 'Academic')).not.toBeChecked();

    await page.goto('/');
    await expect(box(page, 'Academic')).toBeChecked();
    expect(categories(page)).toBeNull();
  });

  test('writes its own values for "Clear" and "Show all"', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect.poll(() => categories(page)).toBe('none');
    await page.getByRole('button', { name: 'Show all' }).click();
    await expect.poll(() => categories(page)).toBe('all');
  });
});

test('search results say whether a place is open without WebGL2', async ({ page }) => {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (getContext, element, args) =>
        args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
    });
  });
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00+05:30'));
  await page.goto('/');
  await expect(page.locator('#no-webgl')).toBeVisible();
  await page.getByRole('combobox', { name: /search/i }).fill('central library');

  await expect(page.getByRole('option', { name: /Mahatma Gandhi Central Library/ })
    .locator('em[data-state]')).toHaveAttribute('data-state', 'open');
});
