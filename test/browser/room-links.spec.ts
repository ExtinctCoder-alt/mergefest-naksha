import { readFileSync } from 'node:fs';
import { expect, test as base } from '@playwright/test';
import type { Indoor, RoomMatch } from '../../src/rooms.ts';

const sampleHall: Indoor = JSON.parse(readFileSync('test/fixtures/sample-hall.json', 'utf8'));
const annexHall: Indoor = {
  ...sampleHall,
  osm: 'way/2',
  floors: {
    f1: {
      label: 'First floor',
      checked: '2026-12-21',
      corridors: [[[10, 50], [90, 50]]],
      absent: ['lift', 'toilet'],
      facilities: [
        { kind: 'entrance', label: 'North porch', at: [10, 50] },
        { kind: 'stairs', label: 'North stairs', at: [25, 70] },
      ],
    },
  },
  rooms: [
    {
      id: 'z101',
      label: '101',
      aliases: ['Annex 101'],
      floor: 'f1',
      at: [65, 32],
      entrance: 'North porch',
      directions: 'Walk up the north stairs to Annex 101.',
    },
  ],
};

const roomsIndex: RoomMatch[] = [
  { building: 'central-library', name: 'Mahatma Gandhi Central Library', id: 'a', label: 'G01', aliases: ['Demo 01'], floorLabel: 'Ground floor' },
  { building: 'central-library', name: 'Mahatma Gandhi Central Library', id: 'b', label: '101', aliases: ['Demo 101'], floorLabel: 'First floor' },
  { building: 'central-library', name: 'Mahatma Gandhi Central Library', id: 'c', label: '102', aliases: ['Demo 102'], floorLabel: 'First floor' },
  { building: 'azad-bhawan', name: 'Azad Bhawan', id: 'z101', label: '101', aliases: ['Annex 101'], floorLabel: 'First floor' },
];

const test = base.extend<{ textOnly: boolean }>({
  textOnly: [false, { option: true }],
  page: async ({ page, context, baseURL, textOnly }, use) => {
    const errors: string[] = [];
    context.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    context.on('weberror', (error) => errors.push(error.error().message));
    if (textOnly) {
      await context.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        canvas.getContext = new Proxy(canvas.getContext, {
          apply: (get, el, args) => (args[0] === 'webgl2' ? null : Reflect.apply(get, el, args)),
        });
      });
    }
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== baseURL) return route.abort();
      if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
      if (url.pathname === '/indoor/rooms.json') return route.fulfill({ json: roomsIndex });
      if (url.pathname === '/indoor/central-library.json') return route.fulfill({ json: sampleHall });
      if (url.pathname === '/indoor/azad-bhawan.json') return route.fulfill({ json: annexHall });
      return route.continue();
    });
    await context.routeWebSocket('**/*', (socket) => socket.close());
    await use(page);
    expect(errors, 'Console errors or uncaught exceptions').toEqual([]);
  },
});

for (const textOnly of [false, true]) {
  test.describe(`shareable room links (${textOnly ? 'without WebGL2' : 'with WebGL2'})`, () => {
    test.use({ textOnly });

    test('copies a room link, reopens it in a fresh tab, follows Back/Forward and restores prior address on close', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const placeContainer = textOnly ? page.locator('#no-webgl-place-details') : page.locator('.maplibregl-popup');

      await page.goto('/?date=2026-12-20#central-library');
      await expect(placeContainer).toContainText('Mahatma Gandhi Central Library');
      await placeContainer.getByRole('button', { name: 'Rooms & floors' }).click();

      const panel = page.getByRole('dialog', { name: 'Mahatma Gandhi Central Library' });
      await expect(panel.locator('h3')).toHaveText('Ground floor');
      await panel.getByRole('button', { name: 'G01' }).click();
      await expect(page).toHaveURL('/?date=2026-12-20#room=central-library/a');

      await panel.getByRole('button', { name: 'First floor' }).click();
      await expect(page).toHaveURL('/?date=2026-12-20#central-library');

      await panel.getByRole('button', { name: '101' }).click();
      await expect(page).toHaveURL('/?date=2026-12-20#room=central-library/b');
      await panel.getByRole('button', { name: /Share a link to 101/ }).click();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(`${new URL(page.url()).origin}/?date=2026-12-20#room=central-library/b`);
      const sharedUrl = await page.evaluate(() => navigator.clipboard.readText());

      // Switch to room 102 and verify Back/Forward restore rooms inside the panel.
      await panel.getByRole('button', { name: '102' }).click();
      await expect(page).toHaveURL('/?date=2026-12-20#room=central-library/c');
      await expect(panel.locator('h3')).toHaveText('102 · First floor');
      await page.goBack();
      await expect(panel.locator('h3')).toHaveText('101 · First floor');
      await expect(panel.locator('svg .selected')).toHaveText('101');
      await page.goForward();
      await expect(panel.locator('h3')).toHaveText('102 · First floor');

      // Closing restores the prior place address and leaves the place card/popup visible.
      await panel.getByRole('button', { name: 'Close' }).click();
      await expect(panel).toHaveCount(0);
      await expect(page).toHaveURL('/?date=2026-12-20#central-library');
      await expect(placeContainer).toContainText('Mahatma Gandhi Central Library');
      await page.goBack();
      await expect(panel.locator('h3')).toHaveText('102 · First floor');

      // Opening the copied link in a fresh tab loads the right floor, highlight, entrance and directions.
      const fresh = await context.newPage();
      await fresh.goto(sharedUrl);
      const freshPanel = fresh.getByRole('dialog', { name: 'Mahatma Gandhi Central Library' });
      await expect(freshPanel.locator('h3')).toHaveText('101 · First floor');
      await expect(freshPanel.locator('svg .selected')).toHaveText('101');
      await expect(freshPanel).toContainText('Nearest entrance: West gate');
      await expect(freshPanel).toContainText('Take the lift to the first floor');
      await fresh.close();
    });

    test('distinguishes identical room numbers across two buildings', async ({ page }) => {
      await page.goto('/#room=central-library/b');
      const libraryPanel = page.getByRole('dialog', { name: 'Mahatma Gandhi Central Library' });
      await expect(libraryPanel.locator('h3')).toHaveText('101 · First floor');
      await expect(libraryPanel).toContainText('Nearest entrance: West gate');

      await page.goto('/#room=azad-bhawan/z101');
      const annexPanel = page.getByRole('dialog', { name: 'Azad Bhawan' });
      await expect(annexPanel.locator('h3')).toHaveText('101 · First floor');
      await expect(annexPanel).toContainText('Nearest entrance: North porch');
      await expect(annexPanel).toContainText('Walk up the north stairs to Annex 101.');
    });

    test('keeps browsing usable for an unknown room ID and failed layout request', async ({ page }) => {
      await page.goto('/#room=central-library/no-such-room');
      const panel = page.getByRole('dialog', { name: 'Mahatma Gandhi Central Library' });
      await expect(panel).toContainText('Room "no-such-room" was not found');
      await panel.getByRole('button', { name: 'G01' }).click();
      await expect(panel.locator('h3')).toHaveText('G01 · Ground floor');
      await panel.getByRole('button', { name: 'Close' }).click();
      await expect(page).toHaveURL('/');

      await page.route('**/indoor/central-library.json', (route) => route.fulfill({ body: 'incomplete response' }));
      await page.goto('/#room=central-library/b');
      await expect(panel).toContainText('Room directions unavailable');
      await panel.getByRole('button', { name: 'Close' }).click();
      await expect(page).toHaveURL('/');
      await page.locator('#place-search').fill('State Bank');
      await page.locator('#place-result-sbi').click();
      await expect(page).toHaveURL(/#sbi$/);
    });

    test('cancels a slow layout request when navigating away', async ({ page }) => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      await page.route('**/indoor/central-library.json', async (route) => {
        await gate;
        await route.fulfill({ json: sampleHall }).catch(() => {});
      });
      const requested = page.waitForRequest('**/indoor/central-library.json');
      await page.goto('/#sbi');
      const placeContainer = textOnly ? page.locator('#no-webgl-place-details') : page.locator('.maplibregl-popup');
      await expect(placeContainer).toContainText('State Bank of India');

      await page.evaluate(() => { location.hash = '#room=central-library/b'; });
      await requested;
      await expect(page.getByRole('dialog', { name: 'Mahatma Gandhi Central Library' })).toContainText('Loading directions');

      await page.goBack();
      await expect(page).toHaveURL(/#sbi$/);
      await expect(page.locator('dialog.room-panel')).toHaveCount(0);
      await expect(placeContainer).toContainText('State Bank of India');
      release();
      // Give any stale response a moment to settle and confirm the panel does not reopen.
      await page.waitForTimeout(150);
      await expect(page.locator('dialog.room-panel')).toHaveCount(0);
      await expect(placeContainer).toContainText('State Bank of India');
    });
  });
}
