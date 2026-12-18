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

function nearestClearShift(box: ScreenRect, covers: readonly ScreenRect[], viewport: Viewport, gap: number): Shift | undefined {
  const xs = [0, gap - box.left, viewport.width - gap - box.right, ...covers.flatMap((c) => [c.right + gap - box.left, c.left - gap - box.right])];
  const ys = [0, gap - box.top, viewport.height - gap - box.bottom, ...covers.flatMap((c) => [c.bottom + gap - box.top, c.top - gap - box.bottom])];
  let best: Shift | undefined;
  for (const x of xs) {
    for (const y of ys) {
      if (!clear(translated(box, [x, y]), covers, viewport, gap)) continue;
      if (!best || Math.abs(x) + Math.abs(y) < Math.abs(best[0]) + Math.abs(best[1])) best = [x, y];
    }
  }
  return best;
}

/** The shortest clear move for the whole popup, including a tight fit. */
export function fullPopupShift(box: ScreenRect, covers: readonly ScreenRect[], viewport: Viewport, gap = 8): Shift | undefined {
  if (clear(box, covers, viewport, 0)) return [0, 0];
  return nearestClearShift(box, covers, viewport, gap)
    ?? nearestClearShift(box, covers, viewport, 1)
    ?? nearestClearShift(box, covers, viewport, 0);
}

/** The shortest clear move, prioritising the name and close button on cramped screens. */
export function popupShift(
  box: ScreenRect,
  essential: ScreenRect,
  covers: readonly ScreenRect[],
  viewport: Viewport,
  gap = 8,
): Shift | undefined {
  return fullPopupShift(box, covers, viewport, gap)
    ?? nearestClearShift(essential, covers, viewport, gap)
    ?? nearestClearShift(essential, covers, viewport, 1)
    ?? nearestClearShift(essential, covers, viewport, 0);
}
