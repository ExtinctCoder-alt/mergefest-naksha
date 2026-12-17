export interface Point {
  x: number;
  y: number;
}

const ROUNDS = 300;

/**
 * Pushes overlapping dots apart until their centres are about `gap` from each other.
 * Returns new points in the same order, and leaves the ones passed in alone.
 */
export function spreadDots(points: Point[], gap: number, width: number, height: number): Point[] {
  const dots = points.map(({ x, y }) => ({ x, y }));
  const clamp = (value: number, size: number) => Math.min(Math.max(value, gap / 2), size - gap / 2);

  for (let round = 0; round < ROUNDS; round++) {
    let overlapped = false;
    for (let i = 0; i < dots.length; i++) {
      for (let j = i + 1; j < dots.length; j++) {
        const a = dots[i]!;
        const b = dots[j]!;
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance >= gap - 0.1) continue;
        overlapped = true;
        // Dots on the very same spot have no direction to part in, so make one up.
        const angle = distance > 0 ? Math.atan2(b.y - a.y, b.x - a.x) : i + j;
        // Each moves half of the overlap.
        const push = (gap - distance) / 2;
        a.x = clamp(a.x - Math.cos(angle) * push, width);
        a.y = clamp(a.y - Math.sin(angle) * push, height);
        b.x = clamp(b.x + Math.cos(angle) * push, width);
        b.y = clamp(b.y + Math.sin(angle) * push, height);
      }
    }
    if (!overlapped) break;
  }
  return dots;
}