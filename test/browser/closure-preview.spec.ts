import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { campusHeight, campusWidth } from '../../src/campus-projection.ts';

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

async function setup(page: Page, view: 'map' | 'directory', notices: unknown[]) {
  await page.route('**/map/**', (route) => route.fulfill({ body: '' }));
  await page.route(
    (target) => target.pathname === '/data/closures.json' && target.searchParams.has('raw'),
    (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `export default ${JSON.stringify(JSON.stringify(notices))};`,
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
}

async function setUpClosurePage(page: Page, view: 'map' | 'directory'): Promise<void> {
  await setup(page, view, closures);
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

const road = {
  title: 'Thomson Marg west',
  line: [[77.8934776, 29.8659968], [77.8943896, 29.8659352]],
  reason: 'Temporary barrier',
  start: `${closureDay}T23:00+05:30`,
  end: `${nextDay}T01:00+05:30`,
  url: 'https://example.com/notice',
};

for (const view of ['map', 'directory'] as const) {
  test(`select a road separately from a place in the ${view}, including without an SVG`, async ({ page }) => {
    await setup(page, view, [...closures, road]);
    await page.route('**/campus.svg', route => route.fulfill({ status: 404 }));
    await page.clock.setFixedTime(liveTime);
    await page.goto(`${url}?date=${closureDay}`);
    const closed = page.locator('#closed-button');
    await closed.click();
    const list = page.locator('#closed-list');
    await expect(list.getByRole('button', { name: /SBI maintenance/ })).toBeEnabled();
    await list.getByRole('button', { name: /Thomson Marg/ }).press('Enter');
    const card = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-pin');
    await expect(card).toContainText(road.reason);
    await expect(card).toContainText(/11:00 pm.*1:00 am IST/);
    await expect(card.getByRole('link', { name: 'Notice' })).toHaveAttribute('href', road.url);
    await card.getByRole('button', { name: /close/i }).first().click();
    await closed.click();
    await list.getByRole('button', { name: /SBI maintenance/ }).click();
    await expect(page.locator('.place-closed')).toContainText('Maintenance');
    await expect(page.locator('.place-closed')).not.toContainText(road.reason);
  });
}

test('a touch selection in the 2D overview survives midnight and expires with the line', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    await setup(page, 'directory', [road]);
    await page.route('**/campus.svg', route => route.fulfill({ body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${campusWidth} ${campusHeight}">
      <path class="campus-boundary" d="M0 0 1 1Z"/>
      <path class="campus-roads" d="M0 0 1 1"/>
      <path class="campus-paths" d="M0 0 1 1"/>
      <g class="campus-buildings"><path d="M0 0 1 1Z"/></g>
    </svg>` }));
    await page.clock.install({ time: new Date(`${closureDay}T23:59:00+05:30`) });
    await page.goto(url);
    await expect(page.locator('.closed-roads circle')).toHaveCount(2);
    await page.locator('#more-button').tap();
    await page.locator('#closed-button').tap();
    await page.locator('#closed-list').getByRole('button', { name: /Thomson Marg/ }).tap();
    await expect(page.locator('.closed-roads g.selected')).toHaveCount(1);
    await page.clock.fastForward('02:00');
    await expect(page.locator('#no-webgl-pin')).toContainText(road.reason);
    await page.clock.fastForward('01:00:00');
    await expect(page.locator('.closed-roads path')).toHaveCount(0);
    await expect(page.locator('#no-webgl-pin')).toBeHidden();
    await expect(page.locator('#closed-button')).toHaveJSProperty('hidden', true);
  } finally {
    await page.close();
  }
});
