import { expect, test, type Page } from '@playwright/test';
import { campusHeight, campusWidth } from '../../src/campus-projection.ts';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${campusWidth} ${campusHeight}">
  <path class="campus-boundary" d="M0 0 1 1Z"/>
  <path class="campus-roads" d="M0 0 1 1"/>
  <path class="campus-paths" d="M0 0 1 1"/>
  <g class="campus-buildings"><path d="M0 0 1 1Z"/></g>
</svg>`;
const features = [
  { name: 'Campus Road', osm: 'way/10', kind: 'Road', geometry: { type: 'MultiLineString', coordinates: [
    [[77.894, 29.866], [77.895, 29.865]], [[77.897, 29.865], [77.898, 29.866]],
  ] } },
  { name: 'Campus Shop', osm: 'node/20', kind: 'Landmark', geometry: { type: 'Point', coordinates: [77.896, 29.866] } },
];
const building = { name: 'Lab Block', osm: 'relation/12', geometry: { type: 'Polygon', coordinates: [
  [[77.895, 29.865], [77.897, 29.865], [77.896, 29.867], [77.895, 29.865]],
  [[77.8958, 29.8655], [77.8962, 29.8655], [77.896, 29.866], [77.8958, 29.8655]],
] } };

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (get, target, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, target, args),
    });
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await page.route('**/map-search.json', route => route.fulfill({ json: features }));
  await page.route('**/buildings.json', route => route.fulfill({ json: [building] }));
  await page.route('**/campus.svg', route => route.fulfill({ body: svg }));
});

async function choose(page: Page, name: string) {
  const input = page.locator('#place-search');
  await input.focus();
  await input.fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().tap();
}

test('2D search switches between roads, points and places and follows Back and Clear', async ({ page }) => {
  await page.goto('/');
  const map = page.locator('.campus-overview > svg');
  const card = page.locator('#no-webgl-pin');
  const road = map.locator('.overview-feature .route');
  await expect(map).toBeVisible();
  await choose(page, 'Campus Road');
  await expect(road).toHaveCount(2);
  await expect(card).toContainText('Campus Road');
  await page.setViewportSize({ width: 844, height: 390 });
  for (const section of await road.all()) await expect(section).toBeInViewport({ ratio: 1 });
  await choose(page, 'Campus Shop');
  await expect(road).toHaveCount(0);
  await expect(map.locator('.halo')).toBeVisible();
  await expect(card).toContainText('Campus Shop');
  await page.goBack();
  await expect(card).toContainText('Campus Road');
  await expect(road).toHaveCount(2);
  await choose(page, 'Mahatma Gandhi Central Library');
  await expect(map.locator('.selection-ring')).toBeVisible();
  await expect(map.locator('.overview-feature')).toHaveCount(0);
  await expect(card).toBeHidden();
  await choose(page, 'Campus Road');
  await expect(map.locator('.selection-ring')).toHaveCount(0);
  await page.locator('#place-search-clear').tap();
  await expect(card).toBeHidden();
  await expect(road).toHaveCount(0);
  await page.goBack();
  await expect(road).toHaveCount(2);
  await card.getByRole('button', { name: 'Close' }).tap();
  await expect(road).toHaveCount(0);
});

test('a linked courtyard fits on load, allows zoom and returns with the details', async ({ page }) => {
  await page.goto('/?date=2026-12-20#building/relation/12');
  const map = page.locator('.campus-overview > svg');
  const outline = map.locator('.overview-feature .outline');
  await expect(outline).toHaveAttribute('d', /^M[^Z]+ZM[^Z]+Z$/);
  await expect(outline).toHaveCSS('fill-rule', 'evenodd');
  const fitted = await map.getAttribute('viewBox');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).tap();
  await expect(map).not.toHaveAttribute('viewBox', fitted!);
  await page.locator('#no-webgl-pin').getByRole('button', { name: 'Close' }).tap();
  await expect(outline).toHaveCount(0);
  await expect(page).toHaveURL('/?date=2026-12-20');
  await page.goBack();
  await expect(outline).toBeVisible();
  await expect(page.locator('#no-webgl-pin')).toContainText('Lab Block');
});

test('a late overview shows the latest selection, even without a hash', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/campus.svg', async route => {
    await pending;
    await route.fulfill({ body: svg });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await choose(page, 'Lab Block');
  await choose(page, 'Campus Shop');
  release();
  await expect(page.locator('.overview-feature .halo')).toBeVisible();
  await expect(page.locator('.overview-feature .outline')).toHaveCount(0);
  await expect(page.locator('#no-webgl-pin')).toContainText('Campus Shop');
});

test('a missing overview keeps the feature card and OSM link usable', async ({ page }) => {
  await page.route('**/campus.svg', route => route.fulfill({ status: 404 }));
  await page.goto('/');
  await choose(page, 'Campus Road');
  await expect(page.locator('.campus-overview')).toHaveCount(0);
  await expect(page.locator('#no-webgl-pin a.place-osm')).toHaveAttribute('href', 'https://www.openstreetmap.org/way/10');
});

test('a shared list highlights and frames dots, syncs with filters, selection, Close and Back/Forward', async ({ page }) => {
  const listHash = '/#list=Campus%20walk/main-building,central-library,sbi';
  await page.goto(listHash);
  const map = page.locator('.campus-overview > svg');
  const card = page.locator('#no-webgl-pin');
  const note = card.getByRole('status');
  await expect(map).toBeVisible();
  await expect(map.locator('circle.list-member')).toHaveCount(3);
  const dimmedCount = await map.locator('circle.dimmed').count();
  expect(dimmedCount).toBeGreaterThan(0);
  await expect(note).toContainText('Campus walk · 3 places');

  // Frames the list closer than the whole campus and still allows manual zoom afterwards.
  const wholeCampusWidth = campusWidth;
  const fittedViewBox = await map.getAttribute('viewBox');
  expect(fittedViewBox).toBeTruthy();
  const [, , fittedW] = fittedViewBox!.split(' ').map(Number);
  expect(fittedW!).toBeLessThan(wholeCampusWidth);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).tap();
  await expect(map).not.toHaveAttribute('viewBox', fittedViewBox!);

  // Category filter updates both hidden count and visible list dots.
  await page.locator('#text-category-filters').getByRole('button', { name: 'Categories' }).tap();
  await page.locator('#text-category-filters').getByRole('checkbox', { name: /Services/ }).uncheck();
  await expect(note).toContainText('Campus walk · 3 places · 1 hidden by your filters');
  await expect(map.locator('circle.list-member:visible')).toHaveCount(2);
  await page.locator('#text-category-filters').getByRole('checkbox', { name: /Services/ }).check();
  await expect(note).toHaveText('Campus walk · 3 places');

  // Selecting a place clears list dimming and highlights that single place; Back restores the list.
  await card.getByRole('button', { name: 'State Bank of India' }).tap();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
  await expect(map.locator('circle.dimmed')).toHaveCount(0);
  await expect(map.locator('.selection-ring')).toBeVisible();
  await page.goBack();
  await expect(map.locator('circle.list-member')).toHaveCount(3);
  await expect(note).toContainText('Campus walk · 3 places');

  // Closing the list clears highlights; Back restores them, Forward clears again.
  await card.getByRole('button', { name: 'Close' }).tap();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
  await expect(map.locator('circle.dimmed')).toHaveCount(0);
  await page.goBack();
  await expect(map.locator('circle.list-member')).toHaveCount(3);
  await page.goForward();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
});

test('a pre-load shared list highlights once the delayed overview finishes loading', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/campus.svg', async route => {
    await pending;
    await route.fulfill({ body: svg });
  });
  await page.goto('/#list=Late%20list/main-building,sbi', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#no-webgl-pin').getByRole('heading', { name: 'Late list' })).toBeVisible();
  release();
  const map = page.locator('.campus-overview > svg');
  await expect(map.locator('circle.list-member')).toHaveCount(2);
  expect(await map.locator('circle.dimmed').count()).toBeGreaterThan(0);
});

test('Show on map in My lists works when campus.svg loads and stays hidden when it fails', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('naksha.named-lists.v1', JSON.stringify([
      { id: 'list-1', name: 'My spots', placeIds: ['main-building', 'sbi'] },
    ]));
  });
  await page.goto('/');
  const map = page.locator('.campus-overview > svg');
  await expect(map).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('button', { name: 'List of places' }).tap();
  const dialog = page.locator('#place-list');
  await dialog.locator('summary').click();
  await dialog.getByRole('button', { name: 'Show on map: My spots' }).tap();
  await expect(page.locator('#no-webgl-pin').getByRole('heading', { name: 'My spots' })).toBeVisible();
  await expect(map.locator('circle.list-member')).toHaveCount(2);

  await page.route('**/campus.svg', route => route.fulfill({ status: 404 }));
  await page.goto('/');
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('button', { name: 'List of places' }).tap();
  await dialog.locator('summary').click();
  await expect(dialog.getByRole('button', { name: 'Show on map: My spots' })).toHaveCount(0);
});
