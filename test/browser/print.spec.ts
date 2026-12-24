import { expect, test, type Page } from '@playwright/test';
import { campusHeight, campusWidth } from '../../src/campus-projection.ts';

const library = 'Mahatma Gandhi Central Library';
const mainGate = 'Main Gate';
const centuryGate = 'Century Gate';
const overview = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${campusWidth} ${campusHeight}">
  <path class="campus-boundary" d="M200 200 1500 200 1500 1650 200 1650Z"/>
  <path class="campus-roads" d="M300 300 1200 300"/>
  <path class="campus-paths" d="M600 300 600 500"/>
  <g class="campus-buildings"><path d="M600 500 750 500 750 600 600 600Z"/></g>
</svg>`;

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname === '/map/campus.svg') {
      return route.fulfill({ contentType: 'image/svg+xml', body: overview });
    }
    // Keep the interactive map on its built-in style.
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    return route.continue();
  });
  await page.addInitScript(() => {
    window.print = () => {
      const calls = Number(document.body.dataset.printCalls ?? 0);
      document.body.dataset.printCalls = String(calls + 1);
    };
  });
});

async function startWithoutWebgl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (getContext, element, args) => args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
    });
  });
  await page.goto('/');
  await expect(page.locator('#no-webgl')).toBeVisible();
}

function printButton(page: Page) {
  return page.getByRole('button', { name: 'Print', exact: true });
}

async function choosePlaces(page: Page, names: string[]): Promise<void> {
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await expect(picker).toBeVisible();
  await picker.getByRole('checkbox', { name: 'Select all' }).press('Space');
  await expect(picker.getByRole('button', { name: 'Print' })).toBeDisabled();
  for (const name of names) {
    await picker.getByRole('checkbox', { name, exact: true }).press('Space');
  }
  await picker.getByRole('button', { name: 'Print' }).press('Enter');
}

async function expectSheet(page: Page, calls: number, names: string[]): Promise<void> {
  await expect(page.locator('body')).toHaveAttribute('data-print-calls', String(calls));
  await expect(page.locator('.print-index p')).toHaveText(names.map((name, i) => `${i + 1}. ${name}`));
  await expect(page.locator('.print-map text')).toHaveText(names.map((_, i) => String(i + 1)));
  await expect(page.locator('.print-footer')).toContainText('© OpenStreetMap contributors');
}

test('prints selected places without WebGL2, restores focus, and replaces the selection', async ({ page }) => {
  await startWithoutWebgl(page);
  const button = printButton(page);
  await button.press('Enter');
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(button).toBeFocused();

  await page.keyboard.press('Control+p');
  await choosePlaces(page, [library, mainGate]);
  await expectSheet(page, 1, [library, mainGate]);
  await expect(page.locator('.print-map .campus-buildings path')).toHaveCount(1);
  await expect(page.locator('.print-no-background')).toHaveCount(0);
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);

  await button.click();
  await picker.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(button).toBeFocused();

  await button.press('Enter');
  await choosePlaces(page, [centuryGate]);
  await expectSheet(page, 2, [centuryGate]);
});

test('prints the bundled campus outline when the overview is missing', async ({ page }) => {
  await page.route('**/map/campus.svg', route => route.fulfill({ status: 404 }));
  await startWithoutWebgl(page);
  await printButton(page).press('Enter');
  await choosePlaces(page, [library, mainGate]);
  await expectSheet(page, 1, [library, mainGate]);
  await expect(page.locator('.print-map polygon.campus-outline')).toHaveAttribute('points', /\d+,\d+/);
  await expect(page.locator('.print-no-background')).toContainText('campus outline');
  await expect(page.locator('.print-map .campus-buildings')).toHaveCount(0);
});

test('prints the overview during context loss and returns to WebGL printing after recovery', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.fallback-label').first()).toBeVisible();
  const canvas = page.locator('.maplibregl-canvas');
  const loseContext = await canvas.evaluateHandle((element: HTMLCanvasElement) =>
    element.getContext('webgl2')?.getExtension('WEBGL_lose_context'));
  await loseContext.evaluate(extension => extension!.loseContext());

  await expect(page.locator('#no-webgl')).toBeVisible();
  await printButton(page).press('Enter');
  await choosePlaces(page, [mainGate]);
  await expectSheet(page, 1, [mainGate]);
  await expect(page.locator('.print-map .campus-buildings path')).toHaveCount(1);

  await loseContext.evaluate(extension => extension!.restoreContext());
  await expect(page.locator('#no-webgl')).toBeHidden();
  await printButton(page).press('Enter');
  await choosePlaces(page, [library]);
  await expectSheet(page, 2, [library]);
  await expect(page.locator('.print-map img')).toHaveAttribute('src', /^data:image\/png/);
});

const savedListsKey = 'naksha.named-lists.v1';

async function expectCheckedPlaces(page: Page, names: string[]): Promise<void> {
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await expect(picker).toBeVisible();
  const checked = await picker.locator('.print-options input[value]:checked').evaluateAll((inputs) =>
    inputs.map((input) => input.parentElement?.textContent ?? ''));
  expect(checked).toEqual(names);
  const label = names.length === 1 ? '1 place selected' : `${names.length} places selected`;
  await expect(picker.locator('output')).toHaveText(label);
}

test('prints a named list from My lists in WebGL, restores focus, and keeps ordinary Print selecting all', async ({ page }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify([
      { id: 'empty', name: 'Empty', placeIds: [] },
      { id: 'gone', name: 'Gone', placeIds: ['not-a-place'] },
      { id: 'event', name: 'Event day', placeIds: ['main-gate', 'convocation-hall', 'sbi', 'not-a-place'] },
    ]));
  }, savedListsKey);
  await page.goto('/');
  await expect(page.locator('.fallback-label').first()).toBeVisible();

  await page.getByRole('button', { name: 'List of places' }).click();
  const dialog = page.locator('#place-list');
  const emptyList = dialog.locator('details').filter({ hasText: 'Empty' });
  await emptyList.locator('summary').click();
  await expect(emptyList.getByRole('button', { name: /Print this list/ })).toHaveCount(0);

  const goneList = dialog.locator('details').filter({ hasText: 'Gone' });
  await goneList.locator('summary').click();
  await expect(goneList.getByRole('button', { name: /Print this list/ })).toHaveCount(0);

  const eventList = dialog.locator('details').filter({ hasText: 'Event day' });
  await eventList.locator('summary').click();
  const listPrintButton = eventList.getByRole('button', { name: 'Print this list: Event day' });
  await expect(listPrintButton).toBeVisible();

  // Preselects available members only, ignoring the unavailable place.
  await listPrintButton.click();
  await expectCheckedPlaces(page, ['State Bank of India', 'Convocation Hall', 'Main Gate']);

  // Editing and cancelling applies only to that attempt and preserves list view + focus.
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await picker.getByRole('checkbox', { name: 'State Bank of India', exact: true }).uncheck();
  await expect(picker.locator('output')).toHaveText('2 places selected');
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(eventList).toHaveAttribute('open', '');
  await expect(listPrintButton).toBeFocused();

  // Escape also returns focus and preserves the list view; reopening restores full list selection.
  await listPrintButton.click();
  await expectCheckedPlaces(page, ['State Bank of India', 'Convocation Hall', 'Main Gate']);
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(eventList).toHaveAttribute('open', '');
  await expect(listPrintButton).toBeFocused();

  // Unchecking before printing changes this print only, not the saved list.
  await listPrintButton.click();
  await picker.getByRole('checkbox', { name: 'State Bank of India', exact: true }).uncheck();
  await picker.getByRole('button', { name: 'Print' }).click();
  await expectSheet(page, 1, ['Convocation Hall', 'Main Gate']);
  await expect(page.locator('.print-map img')).toHaveAttribute('src', /^data:image\/png/);

  // Reopening Print this list still has all three available places checked.
  await listPrintButton.click();
  await expectCheckedPlaces(page, ['State Bank of India', 'Convocation Hall', 'Main Gate']);
  await page.keyboard.press('Escape');

  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), savedListsKey);
  expect(stored.find((entry: { id: string }) => entry.id === 'event').placeIds).toEqual([
    'main-gate',
    'convocation-hall',
    'sbi',
    'not-a-place',
  ]);

  // Ordinary Print still starts with every place selected.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await printButton(page).click();
  const total = await picker.locator('.print-options input[value]').count();
  expect(await picker.locator('.print-options input[value]:checked').count()).toBe(total);
  await expect(picker.locator('output')).toHaveText(`${total} places selected`);
});

test('prints a named list from My lists in the 2D fallback', async ({ page }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify([
      { id: 'empty', name: 'Empty', placeIds: [] },
      { id: 'event', name: 'Event day', placeIds: ['main-gate', 'sbi', 'not-a-place'] },
    ]));
  }, savedListsKey);
  await startWithoutWebgl(page);

  await page.getByRole('button', { name: 'List of places' }).click();
  const dialog = page.locator('#place-list');
  const emptyList = dialog.locator('details').filter({ hasText: 'Empty' });
  await emptyList.locator('summary').click();
  await expect(emptyList.getByRole('button', { name: /Print this list/ })).toHaveCount(0);

  const eventList = dialog.locator('details').filter({ hasText: 'Event day' });
  await eventList.locator('summary').click();
  const listPrintButton = eventList.getByRole('button', { name: 'Print this list: Event day' });
  await listPrintButton.click();
  await expectCheckedPlaces(page, ['State Bank of India', 'Main Gate']);
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await picker.getByRole('button', { name: 'Print' }).click();
  await expectSheet(page, 1, ['State Bank of India', 'Main Gate']);
  await expect(page.locator('.print-map .campus-buildings path')).toHaveCount(1);
});

test('prints a shared list with filtered and unavailable places in WebGL without saving', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.fallback-label').first()).toBeVisible();

  // Hide the Services category so State Bank of India is filtered out on the map.
  await page.locator('.legend-card').getByRole('checkbox', { name: 'Services' }).uncheck();
  await page.evaluate(() => {
    location.hash = '#list=Event%20gate/main-gate,sbi,not-a-place';
  });

  const note = page.locator('#search-note');
  await expect(note).toContainText('Event gate · 2 places · 1 hidden by your filters · 1 place skipped, no longer on the map');
  const listPrintButton = note.getByRole('button', { name: 'Print this list: Event gate' });
  await listPrintButton.click();
  await expectCheckedPlaces(page, ['State Bank of India', 'Main Gate']);

  // Cancelling returns focus to the shared-list print button and keeps the list view.
  await page.keyboard.press('Escape');
  await expect(listPrintButton).toBeFocused();
  await expect(note).toBeVisible();

  await listPrintButton.click();
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await picker.getByRole('button', { name: 'Print' }).click();
  await expectSheet(page, 1, ['State Bank of India', 'Main Gate']);
  await expect(page.locator('.print-map img')).toHaveAttribute('src', /^data:image\/png/);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), savedListsKey)).toEqual([]);

  // A link with no available members has no active print action.
  await page.evaluate(() => {
    location.hash = '#list=Empty/not-a-place';
  });
  await expect(page.locator('#place-notice')).toContainText('None of the places in "Empty" are on the map any more.');
  await expect(note).toBeHidden();
  await expect(page.getByRole('button', { name: /Print this list/ })).toHaveCount(0);
});

test('prints a shared list without WebGL2 and omits print for links with no available members', async ({ page }) => {
  await startWithoutWebgl(page);
  await page.evaluate(() => {
    location.hash = '#list=Event%20gate/main-gate,sbi,not-a-place';
  });

  const card = page.locator('#no-webgl-pin');
  await expect(card.getByRole('heading', { name: 'Event gate' })).toBeVisible();
  const listPrintButton = card.getByRole('button', { name: 'Print this list: Event gate' });
  await listPrintButton.click();
  await expectCheckedPlaces(page, ['State Bank of India', 'Main Gate']);

  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toBeVisible();
  await expect(listPrintButton).toBeFocused();

  await listPrintButton.click();
  await picker.getByRole('button', { name: 'Print' }).click();
  await expectSheet(page, 1, ['State Bank of India', 'Main Gate']);
  await expect(page.locator('.print-map .campus-buildings path')).toHaveCount(1);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), savedListsKey)).toEqual([]);

  await page.evaluate(() => {
    location.hash = '#list=Empty/not-a-place';
  });
  await expect(card).toBeHidden();
  await expect(page.getByRole('button', { name: /Print this list/ })).toHaveCount(0);
});

test('prints "Show all" search results in WebGL, tracks filters, hides at 0 matches, and restores focus', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.fallback-label').first()).toBeVisible();

  // Search for "institute" (matches Central Building Research Institute [Academic] and Institute Hospital [Health]).
  await page.locator('#place-search').fill('institute');
  await page.getByRole('option', { name: 'Show all 2 on the map' }).click();

  const note = page.locator('#search-note');
  const printResults = note.getByRole('button', { name: 'Print results' });
  await expect(note).toContainText('Showing 2 places for "institute"');
  await expect(printResults).toBeVisible();

  // Opens picker preselected with both visible matches; Cancel restores focus and preserves search highlight.
  await printResults.click();
  await expectCheckedPlaces(page, ['Central Building Research Institute', 'Institute Hospital']);
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker).toBeHidden();
  await expect(printResults).toBeFocused();
  await expect(note).toBeVisible();

  // Hide Health so only Academic match remains visible.
  const healthCheckbox = page.locator('.legend-card').getByRole('checkbox', { name: 'Health' });
  await healthCheckbox.uncheck();
  await expect(note).toContainText('Showing 1 of 2, 1 is hidden by your filters');
  await expect(printResults).toBeVisible();

  await printResults.click();
  await expectCheckedPlaces(page, ['Central Building Research Institute']);

  // Escape restores focus and leaves highlight + filter unchanged.
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(printResults).toBeFocused();
  await expect(healthCheckbox).not.toBeChecked();
  await expect(note).toContainText('Showing 1 of 2, 1 is hidden by your filters');

  // Printing prints only the visible match and keeps highlight + filter unchanged.
  await printResults.click();
  await picker.getByRole('button', { name: 'Print' }).click();
  await expectSheet(page, 1, ['Central Building Research Institute']);
  await expect(note).toContainText('Showing 1 of 2, 1 is hidden by your filters');
  await expect(healthCheckbox).not.toBeChecked();

  // Hide Academic too so 0 highlighted places remain visible; Print results is hidden.
  const academicCheckbox = page.locator('.legend-card').getByRole('checkbox', { name: 'Academic' });
  await academicCheckbox.uncheck();
  await expect(note).toContainText('Showing 0 of 2, 2 are hidden by your filters');
  await expect(printResults).toBeHidden();

  // Re-enabling Health brings Print results back with just Institute Hospital.
  await healthCheckbox.check();
  await expect(note).toContainText('Showing 1 of 2, 1 is hidden by your filters');
  await expect(printResults).toBeVisible();
  await printResults.click();
  await expectCheckedPlaces(page, ['Institute Hospital']);
});

test('matches current category and Open now / Open at filters in WebGL print picker', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T11:00:00+05:30'));
  await page.goto('/');
  await expect(page.locator('.fallback-label').first()).toBeVisible();

  const button = printButton(page);
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  const matchFilters = picker.locator('.print-match-filters');

  // Hidden when no filter narrows the places.
  await button.click();
  await expect(picker).toBeVisible();
  await expect(matchFilters).toBeHidden();
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(button).toBeFocused();

  // Turn on Open now at Mon 11:00 IST (4 places with opening hours are open).
  await page.locator('#open-now-toggle').click();
  await button.click();
  await expect(matchFilters).toBeVisible();
  await expect(matchFilters).toBeEnabled();
  await expect(matchFilters).toHaveText('Match current filters (4)');

  // Ordinary open still starts with everything selected until Match current filters is clicked.
  const total = await picker.locator('.print-options input[value]').count();
  expect(await picker.locator('.print-options input[value]:checked').count()).toBe(total);

  await matchFilters.click();
  await expectCheckedPlaces(page, [library, 'Institute Hospital', 'Post Office', 'State Bank of India']);

  // Manual tweak after matching still works and prints the tweaked set.
  await picker.getByRole('checkbox', { name: 'Post Office', exact: true }).uncheck();
  await expect(picker.locator('output')).toHaveText('3 places selected');
  await picker.getByRole('button', { name: 'Print' }).click();
  await expectSheet(page, 1, [library, 'Institute Hospital', 'State Bank of India']);
  await expect(page.locator('#open-now-toggle')).toHaveAttribute('aria-pressed', 'true');

  // Preview Mon 23:00 IST via Open at…: evaluated lazily when the picker reopens (2 places open).
  await page.locator('#open-at-button').click();
  await page.locator('#open-at-input').fill('2026-12-21T23:00');
  await page.locator('#open-at-apply').click();
  await expect(page.locator('#open-at-banner')).toContainText('23:00');

  await button.click();
  await expect(matchFilters).toHaveText('Match current filters (2)');
  await matchFilters.click();
  await expectCheckedPlaces(page, [library, 'Institute Hospital']);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await expect(page.locator('#open-at-banner')).toContainText('23:00');

  // Hide Academic and Health while Open at 23:00 is active -> 0 visible places, disabled button.
  await page.locator('.legend-card').getByRole('checkbox', { name: 'Academic' }).uncheck();
  await page.locator('.legend-card').getByRole('checkbox', { name: 'Health' }).uncheck();
  await button.click();
  await expect(matchFilters).toBeVisible();
  await expect(matchFilters).toBeDisabled();
  await expect(matchFilters).toHaveText('Match current filters (0)');
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(button).toBeFocused();
});

test('matches current category filters in no-WebGL text view print picker', async ({ page }) => {
  await startWithoutWebgl(page);
  const button = printButton(page);
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  const matchFilters = picker.locator('.print-match-filters');

  // Hidden when unfiltered.
  await button.click();
  await expect(matchFilters).toBeHidden();
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(button).toBeFocused();

  // Clear all categories -> 0 visible places, disabled button.
  await page.locator('#text-category-filters').getByRole('button', { name: 'Clear' }).click();
  await button.click();
  await expect(matchFilters).toBeVisible();
  await expect(matchFilters).toBeDisabled();
  await expect(matchFilters).toHaveText('Match current filters (0)');
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(button).toBeFocused();

  // Enable Health only (2 places), match filters, and print the 2D overview.
  await page.locator('#text-category-filters').getByRole('checkbox', { name: 'Health' }).check();
  await button.click();
  await expect(matchFilters).toBeVisible();
  await expect(matchFilters).toBeEnabled();
  await expect(matchFilters).toHaveText('Match current filters (2)');
  await matchFilters.click();
  await expectCheckedPlaces(page, ['Institute Hospital', 'Wellness Centre']);
  await picker.getByRole('button', { name: 'Print' }).click();
  await expectSheet(page, 1, ['Institute Hospital', 'Wellness Centre']);
  await expect(page.locator('.print-map .campus-buildings path')).toHaveCount(1);
});
