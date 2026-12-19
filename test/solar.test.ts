import assert from 'node:assert/strict';
import test from 'node:test';
import { previewTimeFrom, sunPosition } from '../src/solar.ts';

// NASA JPL Horizons observer ephemerides (Sun 10, Earth 399, geodetic site
// 77.89 E, 29.87 N, 0.27 km). Quantity 4, airless apparent azimuth/elevation.
// The timestamps below are UTC. Source: https://ssd-api.jpl.nasa.gov/doc/horizons.html
const reference = [
  ['2026-03-20T00:30:00Z', 86.954744, -5.757005],
  ['2026-03-20T06:30:00Z', 167.193194, 59.362780],
  ['2026-06-21T00:30:00Z', 67.154747, 7.364600],
  ['2026-06-21T06:30:00Z', 143.766230, 82.143706],
  ['2026-09-23T12:30:00Z', 268.479356, 2.239432],
  ['2026-12-20T06:30:00Z', 175.458159, 36.563928],
  ['2026-12-20T12:30:00Z', 247.628338, -8.192534],
  ['2026-12-20T18:30:00Z', 329.803962, -82.622843],
  ['2028-02-29T06:30:00Z', 167.607249, 51.659109],
] as const;

for (const [time, expectedAzimuth, expectedElevation] of reference) {
  test(`solar position agrees with JPL Horizons at ${time}`, () => {
    const { azimuth, elevation } = sunPosition(new Date(time));
    const azimuthError = Math.abs(((azimuth - expectedAzimuth + 540) % 360) - 180);
    assert.ok(azimuthError <= 1, `azimuth error: ${azimuthError}°`);
    assert.ok(Math.abs(elevation - expectedElevation) <= 1, `elevation: ${elevation}°`);
  });
}

test('time preview interprets local clock time as IST, independent of the browser', () => {
  assert.equal(previewTimeFrom('?time=2026-12-20T17:30'), Date.parse('2026-12-20T12:00:00Z'));
  assert.equal(previewTimeFrom('?date=2026-12-20&time=2028-02-29T00:15:24'), Date.parse('2028-02-28T18:45:24Z'));
});

test('invalid or missing previews fall back to the real clock', () => {
  for (const search of ['', '?time=', '?time=2026-02-29T12:00', '?time=2026-12-20T24:00',
    '?time=2026-12-20', '?time=2026-12-20T17:30Z', '?time=2026-12-20T17:60', '?time=tomorrow']) {
    assert.equal(previewTimeFrom(search), null, search);
  }
});
