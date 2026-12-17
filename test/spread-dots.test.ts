import assert from 'node:assert/strict';
import test from 'node:test';
import { spreadDots } from '../src/spread-dots.ts';

test('dots on the same spot are moved apart and stay on the map', () => {
  const same = Array.from({ length: 10 }, () => ({ x: 5, y: 5 }));
  const dots = spreadDots(same, 20, 400, 400);
  for (const [i, a] of dots.entries()) {
    assert.ok(a.x >= 10 && a.x <= 390 && a.y >= 10 && a.y <= 390);
    for (const b of dots.slice(i + 1)) assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= 19);
  }
});

test('dots that are already apart stay where they are', () => {
  const apart = [
    { x: 50, y: 50 },
    { x: 100, y: 50 },
  ];
  assert.deepEqual(spreadDots(apart, 20, 400, 400), apart);
});