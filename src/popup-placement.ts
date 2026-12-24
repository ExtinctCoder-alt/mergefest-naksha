export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Shift = [number, number];
type Viewport = { width: number; height: number };

export const POPUP_WIDTH = 260;

/** Try the normal width first on every recheck, then the widest readable fit. */
export function fitPopupWidth(
  setWidth: (width: number) => void,
  measure: (fullOnly: boolean) => Shift | undefined,
): Shift | undefined {
  setWidth(POPUP_WIDTH);
  let shift = measure(true);
  if (shift) return shift;

  let fallbackWidth = measure(false) ? POPUP_WIDTH : undefined;
  for (let width = POPUP_WIDTH - 32; width >= 132; width -= 32) {
    setWidth(width);
    shift = measure(true);
    if (shift) return shift;
    if (fallbackWidth === undefined && measure(false)) fallbackWidth = width;
  }
  if (fallbackWidth !== undefined) {
    setWidth(fallbackWidth);
    return measure(false);
  }
}

function translated(box: ScreenRect, [x, y]: Shift): ScreenRect {
  return { left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y };
}

function clear(box: ScreenRect, covers: readonly ScreenRect[], { width, height }: Viewport, gap: number): boolean {
  // MapLibre rounds the popup position to the nearest pixel.
  if (box.left < gap - 0.5 || box.top < gap - 0.5 || box.right > width - gap + 0.5 || box.bottom > height - gap + 0.5) return false;
  return !covers.some((c) => box.right > c.left && box.left < c.right && box.bottom > c.top && box.top < c.bottom);
}

function nearestClearShift(boxes: ScreenRect[], covers: readonly ScreenRect[], viewport: Viewport, gap: number): Shift | undefined {
  const xs = [0], ys = [0];
  for (const box of boxes) {
    xs.push(gap - box.left, viewport.width - gap - box.right);
    ys.push(gap - box.top, viewport.height - gap - box.bottom);
    for (const c of covers) {
      xs.push(c.right + gap - box.left, c.left - gap - box.right);
      ys.push(c.bottom + gap - box.top, c.top - gap - box.bottom);
    }
  }
  let best: Shift | undefined;
  for (const x of xs) {
    for (const y of ys) {
      if (!boxes.every(box => clear(translated(box, [x, y]), covers, viewport, gap))) continue;
      if (!best || Math.abs(x) + Math.abs(y) < Math.abs(best[0]) + Math.abs(best[1])) best = [x, y];
    }
  }
  return best;
}

/** The shortest clear move for the whole popup, including a tight fit. */
export function fullPopupShift(box: ScreenRect, covers: readonly ScreenRect[], viewport: Viewport, gap = 8, entrances: ScreenRect[] = []): Shift | undefined {
  const boxes = [box, ...entrances];
  if (boxes.every(b => clear(b, covers, viewport, 0))) return [0, 0];
  return nearestClearShift(boxes, covers, viewport, gap)
    ?? nearestClearShift(boxes, covers, viewport, 1)
    ?? nearestClearShift(boxes, covers, viewport, 0);
}

/**
 * The shortest clear move. When the popup can't clear every overlay, it stays
 * whole on screen and clear of `mustClear`, which lists the covers to avoid from
 * most to least. Only if that fails too does it settle for the name and close button.
 */
export function popupShift(
  box: ScreenRect,
  essential: ScreenRect,
  covers: readonly ScreenRect[],
  viewport: Viewport,
  gap = 8,
  mustClear: readonly (readonly ScreenRect[])[] = [],
): Shift | undefined {
  const full = fullPopupShift(box, covers, viewport, gap);
  if (full) return full;
  for (const fewer of mustClear) {
    const whole = fullPopupShift(box, fewer, viewport, gap);
    if (whole) return whole;
  }
  return nearestClearShift([essential], covers, viewport, gap)
    ?? nearestClearShift([essential], covers, viewport, 1)
    ?? nearestClearShift([essential], covers, viewport, 0);
}
