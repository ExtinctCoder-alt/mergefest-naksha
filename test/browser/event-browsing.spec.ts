import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

const saturday = '2026-12-19';
const sunday = '2026-12-20';
const friday = new Date('2026-12-18T12:00:00+05:30');
const library = 'central-library';
const venue = 'Mahatma Gandhi Central Library';
const timePreview = '2026-12-21T11:00';

const events = [
  { id: 'night', title: 'Astronomy', place: library, start: `${saturday}T23:00+05:30`, end: `${sunday}T01:00+05:30` },
  { id: 'afternoon', title: 'Paper crafts', place: library, start: `${saturday}T14:00+05:30`, end: `${saturday}T15:00+05:30` },
  { id: 'morning', title: 'Printmaking', place: library, start: `${saturday}T10:00+05:30`, end: `${saturday}T11:00+05:30` },
];
const closures = [
  { title: 'Library maintenance', reason: 'Test closure', place: library, start: `${saturday}T16:00+05:30`, end: `${saturday}T18:00+05:30` },
];

let server: ViteDevServer;
let url: string;

test.beforeAll(async () => {
  // Serve raw data modules so each browser can supply its own schedule.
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

async function chooseDate(page: Page, day: string): Promise<void> {
  await page.getByLabel('Date in Roorkee').fill(day);
  await page.getByRole('button', { name: 'Show events' }).press('Enter');
}

async function openWith(page: Page, view: 'map' | 'directory', events: unknown[], closures: unknown[]): Promise<void> {
  await page.route('**/map/**', route => route.fulfill({ body: '' }));
  for (const [file, data] of [['events', events], ['closures', closures]] as const) {
    await page.route(url => url.pathname === `/data/${file}.json` && url.searchParams.has('raw'), route => route.fulfill({
      contentType: 'text/javascript',
      body: `export default ${JSON.stringify(JSON.stringify(data))};`,
    }));
  }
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

for (const view of ['map', 'directory'] as const) {
  test(`browses and restores event dates in the ${view}`, async ({ page }) => {
    await openWith(page, view, events, closures);
    await page.clock.setFixedTime(friday);
    await page.goto(`${url}?time=${timePreview}`);
    await expect(page.locator(view === 'map' ? '.maplibregl-canvas' : '#no-webgl')).toBeVisible();

    const browse = page.getByRole('button', { name: 'Browse events' });
    const list = page.locator('#today-list');
    const closed = page.getByRole('button', { name: /^Closed \(/ });
    await browse.focus();
    await page.keyboard.press('Enter');
    await expect(list.getByText('No upcoming events today.')).toBeVisible();
    await expect(page.getByLabel('Date in Roorkee')).toHaveValue('2026-12-18');

    await chooseDate(page, saturday);
    await expect(list.getByRole('heading')).toHaveText(/Sat, 19 Dec/);
    await expect(list.locator('li strong')).toHaveText(['Printmaking', 'Paper crafts', 'Astronomy']);
    await expect(list.getByRole('button', { name: /Printmaking.*10:00 am.*Mahatma Gandhi Central Library/ })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`date=${saturday}`));
    expect(new URL(page.url()).searchParams.get('time')).toBe(timePreview);

    await chooseDate(page, sunday);
    await expect(list.getByText('No events on this date.')).toBeVisible();
    await page.goBack();
    await expect(page.getByLabel('Date in Roorkee')).toHaveValue(saturday);
    await expect(list.locator('li')).toHaveCount(3);
    await page.goForward();
    await expect(page.getByLabel('Date in Roorkee')).toHaveValue(sunday);
    await expect(list.locator('li')).toHaveCount(0);
    await list.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(browse).toBeFocused();
    await expect(closed).toBeHidden();
    await page.goBack();
    await expect(closed).toBeVisible();

    const sharedDay = page.url();
    await page.reload();
    await closed.click();
    await expect(page.locator('#closed-list')).toContainText('Library maintenance');
    await page.locator('#closed-list').getByRole('button', { name: 'Close', exact: true }).click();
    await browse.press('Enter');
    await expect(page.getByLabel('Date in Roorkee')).toHaveValue(saturday);
    await list.getByRole('button', { name: /Printmaking/ }).click();
    await expect(page).toHaveURL(/#central-library$/);
    const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-place-details');
    await expect(details.getByRole('heading', { name: venue })).toBeVisible();
    await expect(details.locator('.place-events')).toContainText('Printmaking');
    await expect(details.locator('.place-closed')).toContainText('Test closure');

    await page.goto(sharedDay);
    await browse.click();
    await expect(list.locator('li')).toHaveCount(3);
    await page.clock.setFixedTime(new Date(`${saturday}T10:30:00+05:30`));
    await list.getByRole('button', { name: 'Back to today' }).click();
    await expect(list.getByRole('heading')).toHaveText("What's on today");
    await expect(list.getByRole('button', { name: /Printmaking.*On now/ })).toBeVisible();
    await expect(page.getByLabel('Date in Roorkee')).toBeFocused();
    expect(new URL(page.url()).searchParams.has('date')).toBe(false);
    expect(new URL(page.url()).searchParams.get('time')).toBe(timePreview);
  });

  test(`finds an event by name in the ${view}`, async ({ page }) => {
    await page.route('**/map/**', route => route.fulfill({ body: '' }));
    await page.route(url => url.pathname === '/data/events.json' && url.searchParams.has('raw'), route => route.fulfill({
      contentType: 'text/javascript',
      body: `export default ${JSON.stringify(JSON.stringify(events))};`,
    }));
    if (view === 'directory') {
      await page.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        canvas.getContext = new Proxy(canvas.getContext, {
          apply: (getContext, element, args) =>
            args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
        });
      });
    }
    await page.clock.setFixedTime(friday);
    await page.goto(`${url}?date=${sunday}#sbi`);
    const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-place-details');
    await expect(details).toContainText('State Bank of India');

    const search = page.locator('#place-search');
    await search.fill('printmking');
    await expect(page.getByRole('group', { name: 'Events' }).getByRole('option')).toHaveText(/Printmaking.*Sat, 19 Dec, 10:00 am/);
    await search.press('ArrowDown');
    await search.press('Enter');
    await expect(page).toHaveURL(new RegExp(`date=${sunday}#event=morning$`));
    await expect(details.getByRole('heading', { name: venue })).toBeVisible();
    await expect(details.locator('.place-events')).toContainText('Shared event');
    await expect(details.locator('.place-events')).toContainText('Printmaking');

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`date=${sunday}#sbi$`));
    await expect(details).toContainText('State Bank of India');
    await page.goForward();
    await expect(details.locator('.place-events')).toContainText('Printmaking');
  });

  test(`jumps to the next scheduled event day in the ${view}`, async ({ page }) => {
    const wednesday = new Date('2026-12-16T12:00:00+05:30');
    const monday = '2026-12-21';
    const jumpSchedule = [
      ...events,
      { id: 'mon-talk', title: 'Campus walk', place: library, start: `${monday}T15:00+05:30`, end: `${monday}T16:00+05:30` },
    ];
    await page.route('**/map/**', route => route.fulfill({ body: '' }));
    for (const [file, data] of [['events', jumpSchedule], ['closures', closures]] as const) {
      await page.route(url => url.pathname === `/data/${file}.json` && url.searchParams.has('raw'), route => route.fulfill({
        contentType: 'text/javascript',
        body: `export default ${JSON.stringify(JSON.stringify(data))};`,
      }));
    }
    if (view === 'directory') {
      await page.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        canvas.getContext = new Proxy(canvas.getContext, {
          apply: (getContext, element, args) =>
            args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
        });
      });
    }
    await page.clock.setFixedTime(wednesday);
    await page.goto(`${url}?time=${timePreview}`);
    await expect(page.locator(view === 'map' ? '.maplibregl-canvas' : '#no-webgl')).toBeVisible();

    const browse = page.getByRole('button', { name: 'Browse events' });
    const list = page.locator('#today-list');
    const nextButton = list.locator('.event-next-day');
    const status = list.locator('p.sr-only[role="status"]');

    await browse.focus();
    await page.keyboard.press('Enter');
    await expect(list.getByText('No upcoming events today.')).toBeVisible();
    await expect(nextButton).toBeVisible();
    await expect(nextButton).toHaveText('Next event day (Sat, 19 Dec)');

    await nextButton.focus();
    await page.keyboard.press('Enter');
    await expect(list.getByRole('heading')).toHaveText(/Sat, 19 Dec/);
    await expect(list.locator('li strong')).toHaveText(['Printmaking', 'Paper crafts', 'Astronomy']);
    await expect(status).toHaveText("What's on Sat, 19 Dec. 3 events.");
    await expect(page).toHaveURL(new RegExp(`date=${saturday}`));
    expect(new URL(page.url()).searchParams.get('time')).toBe(timePreview);
    await expect(nextButton).toBeVisible();
    await expect(nextButton).toHaveText('Next event day (Mon, 21 Dec)');
    await expect(nextButton).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(list.getByRole('heading')).toHaveText(/Mon, 21 Dec/);
    await expect(list.locator('li strong')).toHaveText(['Campus walk']);
    await expect(status).toHaveText("What's on Mon, 21 Dec. 1 event.");
    await expect(nextButton).toBeHidden();
    await expect(list.getByText('No later scheduled events.')).toBeVisible();
    await expect(list.getByRole('heading')).toBeFocused();

    await chooseDate(page, sunday);
    await expect(list.getByText('No events on this date.')).toBeVisible();
    await expect(nextButton).toHaveText('Next event day (Mon, 21 Dec)');

    await page.goBack();
    await expect(list.getByRole('heading')).toHaveText(/Mon, 21 Dec/);
    await expect(nextButton).toBeHidden();
    await expect(list.getByText('No later scheduled events.')).toBeVisible();

    await page.goBack();
    await expect(list.getByRole('heading')).toHaveText(/Sat, 19 Dec/);
    await expect(nextButton).toHaveText('Next event day (Mon, 21 Dec)');

    await page.goBack();
    await expect(list.getByRole('heading')).toHaveText("What's on today");
    await expect(nextButton).toHaveText('Next event day (Sat, 19 Dec)');

    await page.goForward();
    await expect(list.getByRole('heading')).toHaveText(/Sat, 19 Dec/);
    await expect(nextButton).toHaveText('Next event day (Mon, 21 Dec)');
  });
}

test('keeps an unsubmitted date when the event list refreshes', async ({ page }) => {
  const monday = '2026-12-21';
  const schedule = [
    ...events,
    { id: 'mon-talk', title: 'Campus walk', place: library, start: `${monday}T15:00+05:30`, end: `${monday}T16:00+05:30` },
  ];
  await page.route('**/map/**', route => route.fulfill({ body: '' }));
  for (const [file, data] of [['events', schedule], ['closures', closures]] as const) {
    await page.route(url => url.pathname === `/data/${file}.json` && url.searchParams.has('raw'), route => route.fulfill({
      contentType: 'text/javascript',
      body: `export default ${JSON.stringify(JSON.stringify(data))};`,
    }));
  }
  await page.clock.install({ time: new Date(`${saturday}T10:30:00+05:30`) });
  await page.goto(url);
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();

  const list = page.locator('#today-list');
  const dateInput = page.getByLabel('Date in Roorkee');
  const nextButton = list.locator('.event-next-day');
  const pending = '2027-01-15';

  await page.getByRole('button', { name: 'Browse events' }).click();
  await expect(dateInput).toHaveValue(saturday);
  await expect(list.getByRole('button', { name: /Printmaking.*On now/ })).toBeVisible();
  await expect(nextButton).toHaveText('Next event day (Mon, 21 Dec)');

  await dateInput.fill(pending);
  // Let Printmaking end at 11:00 so refresh() runs from the timer.
  await page.clock.fastForward(31 * 60 * 1000);
  await expect(list.getByRole('button', { name: /Printmaking/ })).toBeHidden();
  await expect(dateInput).toHaveValue(pending);

  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(dateInput).toHaveValue(pending);

  // Advance past Sunday midnight to Monday so refresh() updates the next-day state.
  await page.clock.fastForward(38 * 60 * 60 * 1000);
  await expect(nextButton).toBeHidden();
  await expect(list.getByText('No later scheduled events.')).toBeVisible();
  await expect(dateInput).toHaveValue(pending);

  // Reopening the dialog resets the input to the active day.
  await list.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Browse events' }).click();
  await expect(dateInput).toHaveValue(monday);
});

for (const view of ['map', 'directory'] as const) {
  test(`an event says that its venue is closed in the ${view}`, async ({ page }) => {
    const repairs = { title: 'Repairs', reason: 'Test closure', place: library, start: `${friday.toISOString()}`, end: `${saturday}T14:30+05:30` };
    await openWith(page, view, events, [repairs]);
    await page.clock.setFixedTime(friday);
    await page.goto(`${url}?date=${saturday}`);
    await page.getByRole('button', { name: 'Browse events' }).click();
    const list = page.locator('#today-list');
    const whole = 'Venue closed until 2:30 pm. Check with the organisers.';
    const part = 'Venue closed for part of this event: 2:00 pm – 2:30 pm. Check with the organisers.';
    await expect(list.locator('.event-venue-closed')).toHaveText([whole, part]);
    // The note is read with the event.
    await expect(list.getByRole('button', { name: new RegExp(`Printmaking.*${venue} ${whole}`) })).toBeVisible();

    const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-place-details');
    await list.getByRole('button', { name: /Printmaking/ }).click();
    await expect(details.locator('.place-events li').filter({ hasText: 'Printmaking' })).toContainText(whole);
    await expect(details.locator('.place-events li').filter({ hasText: 'Astronomy' })).not.toContainText('Venue closed');

    await page.goto(`${url}#event=afternoon`);
    await expect(details.getByRole('heading', { name: 'Shared event' })).toBeVisible();
    await expect(details.locator('.place-events')).toContainText(part);
  });
}
