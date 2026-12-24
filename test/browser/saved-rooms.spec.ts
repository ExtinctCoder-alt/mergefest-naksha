import { expect, test, type Page } from '@playwright/test';

const KEY = 'naksha.saved-rooms.v1';
const APJ = 'A.P.J. Abdul Kalam Block';
const saved = (id: string, extra = {}) => ({ building: 'apj-abdul-kalam-block', id, label: id, name: APJ, note: '', ...extra });

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

let requests: string[];
test.beforeEach(async ({ context, baseURL }) => {
  requests = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    if (url.pathname.startsWith('/indoor/')) requests.push(url.pathname);
    return route.continue();
  });
});

async function useTextView(page: Page) {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (get, el, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, el, args),
    });
  });
}

async function startWith(page: Page, rooms: object[]) {
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [KEY, JSON.stringify(rooms)]);
}

async function openRoom(page: Page) {
  const option = page.getByRole('option', { name: /004/ });
  // The search box shows before the map has connected it.
  await expect(async () => {
    await page.locator('#place-search').fill('APJ 004');
    await expect(option).toBeVisible({ timeout: 1000 });
  }).toPass();
  await option.click();
}

async function openMyRooms(page: Page) {
  const listButton = page.getByRole('button', { name: 'List of places' });
  if (!await listButton.isVisible()) await page.getByRole('button', { name: 'More', exact: true }).click();
  await listButton.click();
  return page.locator('.my-rooms');
}

for (const view of ['map', 'text']) {
  test(`a room is saved, given a note and opened again after a reload in the ${view} view`, async ({ page }) => {
    if (view === 'text') await useTextView(page);
    await page.goto('/');
    await openRoom(page);
    const panel = page.getByRole('dialog', { name: APJ });
    await panel.getByRole('button', { name: 'Save room 004 to My rooms' }).click();
    await expect(panel.getByText('★ Saved')).toBeFocused();
    // The star follows the room selected in the panel.
    await panel.getByRole('button', { name: '003', exact: true }).click();
    await expect(panel.getByText('☆ Save room')).toBeVisible();
    await panel.getByRole('button', { name: 'Close' }).click();

    let rooms = await openMyRooms(page);
    await rooms.getByRole('button', { name: `Add note for 004 · ${APJ}` }).click();
    await page.getByRole('textbox', { name: 'Note for 004' }).fill('<b>Maths</b>, Mon 9 am');
    await page.keyboard.press('Enter');
    await expect(rooms.getByRole('button', { name: `Edit note for 004 · ${APJ}` })).toBeFocused();

    await page.reload();
    requests.length = 0;
    await expect(page.locator('#place-search')).toBeVisible();
    expect(requests).toEqual([]);
    rooms = await openMyRooms(page);
    await expect(rooms).toContainText('<b>Maths</b>, Mon 9 am');
    await expect.poll(() => requests).toEqual(['/indoor/rooms.json']);

    const row = rooms.getByRole('button', { name: `004 · ${APJ}`, exact: true });
    await row.click();
    await expect(panel.locator('h3')).toHaveText('004 · Ground floor (0)');
    await expect(panel.locator('svg .selected')).toHaveText('004');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(row).toBeFocused();

    // Clearing the note, then removing the room.
    await rooms.getByRole('button', { name: 'Edit note' }).click();
    await page.getByRole('textbox', { name: 'Note for 004' }).fill('');
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(rooms).not.toContainText('Maths');
    await rooms.getByRole('button', { name: 'Remove' }).click();
    await expect(rooms).toContainText('choose Save room');
    await expect(page.getByRole('heading', { name: 'My rooms' })).toBeFocused();
  });
}

test('unsaving a room from its panel takes it off the list behind it', async ({ page }) => {
  await startWith(page, [saved('003'), saved('004')]);
  await page.goto('/');
  const rooms = await openMyRooms(page);
  await rooms.getByRole('button', { name: `003 · ${APJ}`, exact: true }).click();
  const panel = page.getByRole('dialog', { name: APJ });
  await panel.getByRole('button', { name: 'Remove room 003 from My rooms' }).click();
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(rooms.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'My rooms' })).toBeFocused();
});

test('Back closes a panel opened from My rooms and leaves the list up to date', async ({ page }) => {
  await startWith(page, [saved('003'), saved('004')]);
  await page.goto('/');
  const rooms = await openMyRooms(page);
  await rooms.getByRole('button', { name: `003 · ${APJ}`, exact: true }).click();
  const panel = page.getByRole('dialog', { name: APJ });
  await panel.getByRole('button', { name: 'Remove room 003 from My rooms' }).click();
  await page.goBack();
  await expect(panel).toHaveCount(0);
  await expect(rooms.getByRole('listitem')).toHaveCount(1);
  await expect(rooms.getByRole('listitem')).toContainText('004');
});

test('a room no longer in the survey keeps its note and says so', async ({ page }) => {
  await startWith(page, [saved('999', { note: 'Chemistry lab' }), saved('004')]);
  await page.goto('/');
  const rooms = await openMyRooms(page);
  const gone = rooms.getByRole('listitem').filter({ hasText: '999' });
  await expect(gone).toContainText("This room isn't on the map any more.");
  await expect(gone).toContainText('Chemistry lab');
  await expect(gone.getByRole('button', { name: `999 · ${APJ}`, exact: true })).toHaveCount(0);
  await expect(rooms.getByRole('listitem').filter({ hasText: '004' })).not.toContainText('any more');
  await gone.getByRole('button', { name: 'Remove' }).click();
  await expect(rooms.getByRole('listitem')).toHaveCount(1);
  await expect(rooms.getByRole('button', { name: `004 · ${APJ}`, exact: true })).toBeFocused();
});

test('a failed room index leaves the saved rooms there and working', async ({ page }) => {
  await startWith(page, [saved('004', { note: 'Maths' })]);
  await page.route('**/indoor/rooms.json', route => route.fulfill({ status: 503 }));
  await page.goto('/');
  const failed = page.waitForResponse('**/indoor/rooms.json');
  const rooms = await openMyRooms(page);
  await failed;
  await expect(rooms).toContainText('Maths');
  await expect(rooms).not.toContainText('any more');
  await rooms.getByRole('button', { name: `004 · ${APJ}`, exact: true }).click();
  await expect(page.getByRole('dialog', { name: APJ })).toContainText('Room 004 is farther along');
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), KEY)).toEqual([saved('004', { note: 'Maths' })]);
});

test('two buildings with the same room number open their own rooms', async ({ page }) => {
  const hall = { building: 'central-library', id: '004', label: '004', name: 'Library' };
  await page.route('**/indoor/rooms.json', route => route.fulfill({ json: [
    { ...hall, aliases: [], floorLabel: 'Ground floor' },
    { building: 'apj-abdul-kalam-block', name: APJ, id: '004', label: '004', aliases: [], floorLabel: 'Ground floor (0)' },
  ] }));
  await startWith(page, [{ ...hall, note: 'Reading' }, saved('004', { note: 'Maths' })]);
  await page.goto('/');
  const rooms = await openMyRooms(page);
  await expect(rooms.getByRole('listitem')).toHaveCount(2);
  await rooms.getByRole('listitem').filter({ hasText: 'Reading' }).getByRole('button', { name: 'Remove' }).click();
  await expect(rooms.getByRole('listitem')).toHaveText(/^004 · A\.P\.J\. Abdul Kalam Block/);
  await rooms.getByRole('button', { name: `004 · ${APJ}`, exact: true }).click();
  await expect(page.getByRole('dialog', { name: APJ }).locator('h3')).toHaveText('004 · Ground floor (0)');
});

test('with storage blocked, rooms still open and have no star', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.goto('/');
  await openRoom(page);
  const panel = page.getByRole('dialog', { name: APJ });
  await expect(panel.locator('h3')).toHaveText('004 · Ground floor (0)');
  await expect(panel.getByRole('button', { name: /My rooms/ })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Close' }).click();
  await openMyRooms(page);
  await expect(page.getByRole('heading', { name: 'My lists' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'My rooms' })).toHaveCount(0);
});

for (const viewport of [{ width: 360, height: 740 }, { width: 740, height: 360 }]) {
  test(`My rooms fits at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await startWith(page, [saved('004', { note: 'Averyveryverylongnotewithoutspaces'.repeat(2) })]);
    await page.goto('/');
    const rooms = await openMyRooms(page);
    await rooms.getByRole('button', { name: 'Edit note' }).click();
    const save = page.getByRole('button', { name: 'Save note' });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport({ ratio: 1 });
    const body = page.locator('#place-list .place-list-body');
    expect(await body.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
}
