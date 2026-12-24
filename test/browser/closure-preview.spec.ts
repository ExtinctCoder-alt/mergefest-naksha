import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

const liveTime = new Date('2026-12-23T12:00:00+05:30');
const closureDay = '2027-01-04';
const nextDay = '2027-01-05';
const sbiName = 'State Bank of India';

const closures = [
  {
    title: 'SBI maintenance',
    place: 'sbi',
    start: `${closureDay}T12:00+05:30`,
    end: `${closureDay}T14:00+05:30`,
    reason: 'Maintenance',
  },
];

let server: ViteDevServer;
let url: string;

test.beforeAll(async () => {
  server = await createServer({
    define: { 'import.meta.env.VITE_MAP_BASE': JSON.stringify('/map/') },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
});

test.afterAll(async () => {
  await server?.close();
});

async function chooseTime(page: Page, value: string): Promise<void> {
  await page.getByRole('button', { name: 'Open at…' }).click();
  await page.getByLabel('Date & time (IST)').fill(value);
  await page.getByRole('button', { name: 'Apply' }).click();
}

async function expectClosedDialog(page: Page, heading: string, rowTime: string): Promise<void> {
  await page.locator('#closed-button').click();
  const dialog = page.locator('#closed-list');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: heading })).toBeVisible();
  await expect(dialog.locator('.place-event-time')).toHaveText(rowTime);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function expectEventsHeading(page: Page, heading: string): Promise<void> {
  await page.locator('#today-button').click();
  const dialog = page.locator('#today-list');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: heading })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function setUpClosurePage(page: Page, view: 'map' | 'directory'): Promise<void> {
  await page.route('**/map/**', (route) => route.fulfill({ body: '' }));
  await page.route(
    (target) => target.pathname === '/data/closures.json' && target.searchParams.has('raw'),
    (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `export default ${JSON.stringify(JSON.stringify(closures))};`,
      }),
  );

  if (view === 'directory') {
    await page.addInitScript(() => {
      const canvas = HTMLCanvasElement.prototype;
      canvas.getContext = new Proxy(canvas.getContext, {
        apply: (getContext, element, args) =>
          args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
      });
    });
  }

  await page.clock.setFixedTime(liveTime);
}

for (const view of ['map', 'directory'] as const) {
  test(`syncs temporary closure status, notice and Closed list with Open at previews in the ${view}`, async ({ page }) => {
    await setUpClosurePage(page, view);
    const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-place-details');
    const closedButton = page.locator('#closed-button');

    // 1. Direct link to a place temporarily closed at the selected time
    await page.goto(`${url}?time=${closureDay}T12:30#sbi`);
    await expect(page.locator(view === 'map' ? '.maplibregl-canvas' : '#no-webgl')).toBeVisible();
    await expect(details.getByRole('heading', { name: sbiName })).toBeVisible();
    await expect(details.locator('.place-hours')).toHaveText('Closed at selected time');
    await expect(details.locator('.place-closed')).toContainText('Closed until 2:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');
    await expect(closedButton).toBeVisible();
    await expect(closedButton).toHaveText('Closed (1)');
    await expectClosedDialog(page, 'Closed Mon, 4 Jan', 'Closed until 2:00 pm');

    // 2. Move before the closure starts: upcoming closure appears in Closed list and notice, not hours status
    await chooseTime(page, `${closureDay}T10:00`);
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toContainText('Closed from 12:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');
    await expect(closedButton).toBeVisible();
    await expect(closedButton).toHaveText('Closed (1)');
    await expectClosedDialog(page, 'Closed Mon, 4 Jan', 'Closed from 12:00 pm');

    // 3. Move outside the closure
    await chooseTime(page, `${closureDay}T14:30`);
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toHaveCount(0);
    await expect(closedButton).toBeHidden();

    // 4. Move back into the closure
    await chooseTime(page, `${closureDay}T12:30`);
    await expect(details.locator('.place-hours')).toHaveText('Closed at selected time');
    await expect(details.locator('.place-closed')).toContainText('Closed until 2:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');
    await expect(closedButton).toBeVisible();
    await expect(closedButton).toHaveText('Closed (1)');
    await expectClosedDialog(page, 'Closed Mon, 4 Jan', 'Closed until 2:00 pm');

    // 5. Reset to now restores live-time status and hides the Closed button
    await page.getByRole('button', { name: 'Reset to now' }).click();
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toHaveCount(0);
    await expect(closedButton).toBeHidden();
  });

  test(`gives ?time= precedence over ?date= for closures and restores via Back/Forward in the ${view}`, async ({ page }) => {
    await setUpClosurePage(page, view);
    const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-place-details');
    const closedButton = page.locator('#closed-button');

    // 6. Standalone ?date= link keeps full-day closure wording
    await page.goto(`${url}?date=${closureDay}#sbi`);
    await expect(details.getByRole('heading', { name: sbiName })).toBeVisible();
    await expect(details.locator('.place-closed')).toContainText('Closed 12:00 pm – 2:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');
    await expect(closedButton).toBeVisible();
    await expect(closedButton).toHaveText('Closed (1)');
    await expectClosedDialog(page, 'Closed Mon, 4 Jan', 'Closed 12:00 pm – 2:00 pm');

    // 7. Combined ?date= and ?time=: ?time= wins for closures and hours; Browse events still follows ?date=
    await page.goto(`${url}?date=${closureDay}&time=${nextDay}T12:30#sbi`);
    await expect(details.getByRole('heading', { name: sbiName })).toBeVisible();
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toHaveCount(0);
    await expect(closedButton).toBeHidden();
    await expectEventsHeading(page, "What's on Mon, 4 Jan");

    await page.goto(`${url}?date=2026-12-23&time=${closureDay}T12:30#sbi`);
    await expect(details.getByRole('heading', { name: sbiName })).toBeVisible();
    await expect(details.locator('.place-hours')).toHaveText('Closed at selected time');
    await expect(details.locator('.place-closed')).toContainText('Closed until 2:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');
    await expect(closedButton).toBeVisible();
    await expect(closedButton).toHaveText('Closed (1)');
    await expectClosedDialog(page, 'Closed Mon, 4 Jan', 'Closed until 2:00 pm');
    await expectEventsHeading(page, "What's on Wed, 23 Dec");

    // 8. Back/Forward restores Closed button, dialog, notice and hours without reloading
    await page.evaluate(
      ([liveUrl, upcomingUrl]) => {
        history.pushState(null, '', liveUrl);
        history.pushState(null, '', upcomingUrl);
      },
      [`${url}?date=2026-12-23#sbi`, `${url}?date=2026-12-23&time=${closureDay}T10:00#sbi`],
    );

    await page.goBack();
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toHaveCount(0);
    await expect(closedButton).toBeHidden();

    await page.goBack();
    await expect(details.locator('.place-hours')).toHaveText('Closed at selected time');
    await expect(details.locator('.place-closed')).toContainText('Closed until 2:00 pm');
    await expect(closedButton).toBeVisible();
    await expect(closedButton).toHaveText('Closed (1)');
    await expectClosedDialog(page, 'Closed Mon, 4 Jan', 'Closed until 2:00 pm');

    await page.goForward();
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toHaveCount(0);
    await expect(closedButton).toBeHidden();

    await page.goForward();
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toContainText('Closed from 12:00 pm');
    await expect(closedButton).toBeVisible();
    await expect(closedButton).toHaveText('Closed (1)');
    await expectClosedDialog(page, 'Closed Mon, 4 Jan', 'Closed from 12:00 pm');
  });
}
