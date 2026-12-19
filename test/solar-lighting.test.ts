import assert from 'node:assert/strict';
import test from 'node:test';
import type { LightSpecification, SkySpecification } from 'maplibre-gl';
import { SolarLighting, solarStyle } from '../src/solar-lighting.ts';

function mapStub() {
  const lights: LightSpecification[] = [];
  const skies: (SkySpecification | undefined)[] = [];
  const map = {
    pitch: 0,
    getPitch() { return this.pitch; },
    getLight: () => ({ anchor: 'viewport', intensity: 0.4 } as LightSpecification),
    getSky: () => undefined,
    setLight: (light: LightSpecification) => lights.push(light),
    setSky: (sky: SkySpecification | undefined) => skies.push(sky),
  };
  return { map, lights, skies };
}

test('sun azimuth is map-relative and elevation converts to the polar angle', () => {
  const { light } = solarStyle({ azimuth: 125, elevation: 35 }, false, false);
  assert.equal(light.anchor, 'map');
  assert.deepEqual(light.position, [1.15, 125, 55]);
  assert.equal(solarStyle({ azimuth: 250, elevation: -15 }, false, false).light.intensity, 0);
  assert.equal(solarStyle({ azimuth: 250, elevation: -15 }, false, false).light.color, '#ffffff');
});

test('both themes have distinct daylight, twilight and nighttime skies', () => {
  for (const dark of [false, true]) {
    const top = (elevation: number) => solarStyle({ azimuth: 180, elevation }, dark, false).sky;
    const noon = top(40);
    const sunset = top(0);
    const night = top(-20);
    assert.notEqual(noon['sky-color'], night['sky-color']);
    assert.notEqual(sunset['horizon-color'], noon['horizon-color']);
    assert.notEqual(sunset['horizon-color'], night['horizon-color']);
    assert.equal(noon['fog-ground-blend'], 1);
  }
  assert.notEqual(solarStyle({ azimuth: 180, elevation: 40 }, false, false).sky['sky-color'],
    solarStyle({ azimuth: 180, elevation: 40 }, true, false).sky['sky-color']);
});

test('reduced motion disables all light and sky transitions', () => {
  const style = solarStyle({ azimuth: 100, elevation: 10 }, false, true);
  for (const properties of [style.light, style.sky]) {
    for (const [key, value] of Object.entries(properties)) {
      if (key.endsWith('-transition')) assert.deepEqual(value, { duration: 0, delay: 0 });
    }
  }
});

test('flat maps and fallback styles do not incur lighting updates; clock ticks update a tilted map', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { map, lights, skies } = mapStub();
  let now = Date.parse('2026-12-20T06:30:00Z');
  const lighting = new SolarLighting(map, () => ({ dark: false, reducedMotion: false }), null, () => now);
  lighting.styleLoaded(true);
  lighting.refresh();
  t.mock.timers.tick(120_000);
  assert.equal(lights.length, 0);
  map.pitch = 65;
  lighting.pitchChanged();
  assert.equal(lights.length, 1);
  for (let i = 0; i < 100; i++) lighting.pitchChanged();
  assert.equal(lights.length, 1);
  now += 60_000;
  t.mock.timers.tick(60_000);
  assert.equal(lights.length, 2);
  assert.notDeepEqual(lights[0]!.position, lights[1]!.position);
  map.pitch = 0;
  lighting.pitchChanged();
  assert.equal(lights.length, 3);
  assert.equal(lights[2]!.anchor, 'viewport');
  assert.equal(lights[2]!.intensity, 0.4);
  assert.equal(skies[2], undefined);
  t.mock.timers.tick(120_000);
  assert.equal(lights.length, 3);
  lighting.styleLoaded(false);
  map.pitch = 75;
  lighting.pitchChanged();
  assert.equal(lights.length, 3);
  lighting.styleChanging();
});

test('fixed-time previews do not tick, but update for theme, motion and style changes', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { map, lights, skies } = mapStub();
  let dark = false;
  let reducedMotion = false;
  const lighting = new SolarLighting(map, () => ({ dark, reducedMotion }), Date.parse('2026-12-20T06:30:00Z'));
  map.pitch = 75;
  lighting.styleLoaded(true);
  t.mock.timers.tick(120_000);
  assert.equal(lights.length, 1);
  dark = reducedMotion = true;
  lighting.refresh();
  assert.equal(lights.length, 2);
  assert.deepEqual(lights[0]!.position, lights[1]!.position);
  assert.notEqual(skies[0]!['sky-color'], skies[1]!['sky-color']);
  assert.deepEqual(lights[1]!['position-transition'], { duration: 0, delay: 0 });
  lighting.styleChanging();
  lighting.refresh();
  assert.equal(lights.length, 2);
  lighting.styleLoaded(true);
  assert.equal(lights.length, 3);
  lighting.styleChanging();
});
