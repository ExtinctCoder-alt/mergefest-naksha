import { expect, test, type Page } from '@playwright/test';

const code = 'CPM235JP5M';
const name = 'पिकनिक / spot #1 🧺';
const named = `/#pin=${code}/${encodeURIComponent(name)}`;

test.use({ viewport: { width: 390, height: 800 } });

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    return route.continue();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { document.title = text; } } });
  });
});

async function withoutMap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (getContext, element, args) => args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
    });
  });
}

for (const view of ['map', 'directory'] as const) {
  test(`a pin is named and shared with the keyboard in the ${view}`, async ({ page, baseURL }) => {
    if (view === 'directory') await withoutMap(page);
    await page.goto(`/#pin=${code}`);
    const card = page.locator('.dropped-pin-card');
    await expect(card.getByRole('heading', { name: 'Dropped pin' })).toBeVisible();

    const add = card.getByRole('button', { name: 'Add a name' });
    await add.press('Enter');
    const field = card.getByLabel('Pin name (optional)');
    await expect(field).toBeFocused();
    // Escape closes the field, and keeps the pin.
    await field.press('Escape');
    await expect(add).toBeFocused();

    await add.press('Enter');
    await field.fill(name);
    await field.press('Enter');
    await expect(card.getByRole('heading', { name })).toBeVisible();
    await expect(card).toBeFocused();
    await expect(card).toContainText('CPM 235J P5M');
    await expect(page).toHaveURL(named);
    if (view === 'map') await expect(page.getByRole('button', { name: `${name}, dropped pin` })).toBeVisible();
    await card.getByRole('button', { name: 'Copy a link to this pin' }).click();
    await expect(page).toHaveTitle(`${baseURL}${named}`);

    // Back and Forward keep the name.
    await page.evaluate(() => { location.hash = '#sbi'; });
    await expect(card).toBeHidden();
    await page.goBack();
    await expect(card.getByRole('heading', { name })).toBeVisible();
    await page.goForward();
    await expect(card).toBeHidden();
    await page.goBack();

    await card.getByRole('button', { name: 'Change name' }).click();
    await expect(field).toHaveValue(name);
    await field.fill('');
    await field.press('Enter');
    await expect(card.getByRole('heading', { name: 'Dropped pin' })).toBeVisible();
    await expect(page).toHaveURL(`/#pin=${code}`);
  });

  test(`a named link shows the name as text and where the pin is in the ${view}`, async ({ page }) => {
    if (view === 'directory') await withoutMap(page);
    await page.goto(`/#pin=${code}/${encodeURIComponent('<b>Tea</b>')}`);
    const card = page.locator('.dropped-pin-card');
    await expect(card.getByRole('heading')).toHaveText('<b>Tea</b>');
    await expect(card.locator('.dropped-pin-nearest')).toContainText('from');
    await expect(card).toContainText('CPM 235J P5M');

    // The same spot with another name, then with a damaged one.
    await page.evaluate((hash) => { location.hash = hash; }, `#pin=${code}/Coffee`);
    await expect(card.getByRole('heading')).toHaveText('Coffee');
    await page.evaluate((hash) => { location.hash = hash; }, `#pin=${code}/%E0%A4`);
    await expect(card.getByRole('heading')).toHaveText('Dropped pin');
  });
}
