import assert from 'node:assert/strict';
import test from 'node:test';
import { fitPopupWidth, fullPopupShift, popupShift, POPUP_WIDTH, type ScreenRect } from '../src/popup-placement.ts';

function move(box: ScreenRect, shift: [number, number] | undefined): ScreenRect {
  assert.ok(shift);
  const [x, y] = shift;
  return { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
}

function overlap(a: ScreenRect, b: ScreenRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function assertClear(box: ScreenRect, covers: ScreenRect[], viewport: { width: number; height: number }): void {
  assert.ok(box.left >= 0 && box.top >= 0 && box.right <= viewport.width && box.bottom <= viewport.height);
  assert.ok(covers.every((cover) => !overlap(box, cover)));
}

test('does not move a popup when it is already clear of the legend', () => {
  const popup = { left: 300, right: 560, top: 100, bottom: 220 };
  const legend = { left: 610, right: 728, top: 12, bottom: 212 };
  assert.deepEqual(popupShift(popup, popup, [legend], { width: 740, height: 360 }), [0, 0]);
});

test('keeps a door clear of the search bar even when the popup already fits', () => {
  const viewport = { width: 740, height: 360 };
  const popup = { left: 203, right: 463, top: 132, bottom: 352 };
  const door = { left: 343, right: 371, top: 63, bottom: 91 };
  const card = { left: 12, right: 348, top: 12, bottom: 72 };
  const shift = fullPopupShift(popup, [card], viewport, 8, [door]);
  assertClear(move(popup, shift), [card], viewport);
  assertClear(move(door, shift), [card], viewport);
});

test('moves a popup away from both an expanded legend and the title card in landscape', () => {
  const viewport = { width: 740, height: 360 };
  const popup = { left: 456, right: 716, top: 85, bottom: 240 };
  const title = { left: 12, right: 448, top: 12, bottom: 200 };
  const legend = { left: 617, right: 728, top: 12, bottom: 212 };
  const controls = { left: 700, right: 732, top: 245, bottom: 310 };
  const covers = [title, legend, controls];
  const shift = popupShift(popup, popup, covers, viewport);
  assertClear(move(popup, shift), covers, viewport);
  assert.notDeepEqual(shift, [0, 0]);
});

test('recalculates when a previously collapsed legend expands', () => {
  const viewport = { width: 740, height: 360 };
  const popup = { left: 456, right: 716, top: 85, bottom: 240 };
  const collapsed = { left: 639, right: 728, top: 12, bottom: 49 };
  const expanded = { left: 617, right: 728, top: 12, bottom: 212 };
  assert.deepEqual(popupShift(popup, popup, [collapsed], viewport), [0, 0]);
  assertClear(move(popup, popupShift(popup, popup, [expanded], viewport)), [expanded], viewport);
});

test('prioritises the name and close button when the full popup cannot fit', () => {
  const viewport = { width: 300, height: 220 };
  const covers = [{ left: 0, right: 300, top: 0, bottom: 135 }, { left: 0, right: 300, top: 175, bottom: 220 }];
  const popup = { left: 35, right: 265, top: 90, bottom: 200 };
  const essential = { left: 45, right: 255, top: 96, bottom: 122 };
  assertClear(move(essential, popupShift(popup, essential, covers, viewport)), covers, viewport);
});

test('signals when a cramped screen needs a narrower popup', () => {
  const viewport = { width: 320, height: 480 };
  const covers = [{ left: 0, right: 320, top: 0, bottom: 269 }, { left: 200, right: 320, top: 277, bottom: 480 }];
  const wide = { left: 30, right: 290, top: 100, bottom: 255 };
  const wideHeading = { left: 40, right: 290, top: 100, bottom: 160 };
  assert.equal(popupShift(wide, wideHeading, covers, viewport), undefined);
  const narrow = { left: 25, right: 193, top: 100, bottom: 270 };
  const narrowHeading = { left: 35, right: 193, top: 100, bottom: 170 };
  assertClear(move(narrowHeading, popupShift(narrow, narrowHeading, covers, viewport)), covers, viewport);
});

test('a taller popup can fit between the title and legend when made narrower', () => {
  const viewport = { width: 740, height: 360 };
  const covers = [{ left: 12, right: 448, top: 12, bottom: 200 }, { left: 617, right: 728, top: 12, bottom: 212 }];
  const wide = { left: 433, right: 693, top: 210, bottom: 393 };
  assert.equal(fullPopupShift(wide, covers, viewport), undefined);
  const narrow = { left: 433, right: 597, top: 100, bottom: 310 };
  const shift = fullPopupShift(narrow, covers, viewport);
  assertClear(move(narrow, shift), covers, viewport);
});

test('restores the normal popup width after the legend collapses or the viewport grows', () => {
  let width = POPUP_WIDTH;
  let available = 170;
  const setWidth = (next: number) => { width = next; };
  const measure = (fullOnly: boolean): [number, number] | undefined =>
    width <= available || !fullOnly ? [0, 0] : undefined;

  assert.deepEqual(fitPopupWidth(setWidth, measure), [0, 0]);
  assert.equal(width, 164);
  // Another check in the same cramped layout keeps the readable narrow width.
  assert.deepEqual(fitPopupWidth(setWidth, measure), [0, 0]);
  assert.equal(width, 164);

  available = POPUP_WIDTH;
  assert.deepEqual(fitPopupWidth(setWidth, measure), [0, 0]);
  assert.equal(width, POPUP_WIDTH);
});

test('keeps the widest readable heading if no width can fit the entire popup', () => {
  let width = POPUP_WIDTH;
  const shift = fitPopupWidth(
    (next) => { width = next; },
    (fullOnly) => !fullOnly && width <= 200 ? [5, 10] : undefined,
  );
  assert.deepEqual(shift, [5, 10]);
  assert.equal(width, 196);
});

for (const [width, height] of [[360, 740], [740, 360], [1280, 800]] as const) {
  test(`keeps popups near all four edges clear at ${width} × ${height}`, () => {
    const viewport = { width, height };
    const title = { left: 12, top: 12, right: Math.min(width - 12, 400), bottom: 135 };
    const legend = { left: width - 120, top: width < 500 ? 145 : 12, right: width - 12, bottom: width < 500 ? 320 : 180 };
    const covers = [title, legend, { left: width - 45, right: width - 8, top: height - 80, bottom: height - 8 }];
    const box = (left: number, top: number): ScreenRect => ({ left, top, right: left + 200, bottom: top + 100 });
    const positions = [box(-40, height / 2), box(width - 160, height / 2), box(width / 2 - 100, -40), box(width / 2 - 100, height - 50)];
    for (const popup of positions) assertClear(move(popup, popupShift(popup, popup, covers, viewport)), covers, viewport);
  });
}

test('keeps the whole popup on a small phone, over the small controls if it has to', () => {
  const viewport = { width: 320, height: 568 };
  const title = { left: 12, right: 308, top: 12, bottom: 118 };
  const zoom = { left: 275, right: 308, top: 470, bottom: 540 };
  const popup = { left: 30, right: 290, top: 306, bottom: 728 };
  const essential = { left: 40, right: 285, top: 306, bottom: 340 };
  const shift = popupShift(popup, essential, [title, zoom], viewport, 8, [[title]]);
  assertClear(move(popup, shift), [title], viewport);
});

test('prefers staying clear of the categories card when the popup still fits', () => {
  const viewport = { width: 320, height: 568 };
  const title = { left: 12, right: 308, top: 12, bottom: 118 };
  const categories = { left: 200, right: 308, top: 126, bottom: 158 };
  const zoom = { left: 275, right: 308, top: 470, bottom: 540 };
  const popup = { left: 30, right: 290, top: 306, bottom: 656 };
  const shift = popupShift(popup, popup, [title, categories, zoom], viewport, 8, [[title, categories], [title]]);
  assertClear(move(popup, shift), [title, categories], viewport);
});
