import type { LightSpecification, SkySpecification } from 'maplibre-gl';
import { sunPosition, type SunPosition } from './solar.ts';

const UPDATE_INTERVAL = 60_000;
const DEFAULT_LIGHT: LightSpecification = {
  anchor: 'viewport', position: [1.15, 210, 30], color: '#ffffff', intensity: 0.5,
};

interface SkyColors {
  sky: string;
  horizon: string;
  haze: string;
}

// The sky follows solar elevation, but each palette is matched to the map's
// independently selected light or dark theme. Interpolation avoids jumps at twilight.
const SKY_STOPS: { elevation: number; light: SkyColors; dark: SkyColors }[] = [
  { elevation: -12, light: { sky: '#14233d', horizon: '#354761', haze: '#5b6677' }, dark: { sky: '#101b30', horizon: '#25354b', haze: '#354555' } },
  { elevation: -5, light: { sky: '#344d75', horizon: '#c48d83', haze: '#c2a09b' }, dark: { sky: '#263754', horizon: '#8b5f68', haze: '#5d5865' } },
  { elevation: 0, light: { sky: '#749fc9', horizon: '#ffc38c', haze: '#f0c5a7' }, dark: { sky: '#456b9c', horizon: '#d5956d', haze: '#907e79' } },
  { elevation: 15, light: { sky: '#78b9ef', horizon: '#e4eff4', haze: '#dce8ef' }, dark: { sky: '#497fb6', horizon: '#a2bccb', haze: '#7f97a8' } },
  { elevation: 35, light: { sky: '#65adeb', horizon: '#d9edf8', haze: '#e0eef4' }, dark: { sky: '#3976ad', horizon: '#9db9cd', haze: '#7899ad' } },
];

function mixColor(from: string, to: string, fraction: number): string {
  const channel = (offset: number) => Math.round(
    parseInt(from.slice(offset, offset + 2), 16) * (1 - fraction)
    + parseInt(to.slice(offset, offset + 2), 16) * fraction,
  ).toString(16).padStart(2, '0');
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

function skyColors(elevation: number, dark: boolean): SkyColors {
  const theme = dark ? 'dark' : 'light';
  const upperIndex = SKY_STOPS.findIndex((stop) => elevation <= stop.elevation);
  if (upperIndex === -1) return SKY_STOPS[SKY_STOPS.length - 1]![theme];
  if (upperIndex === 0) return SKY_STOPS[0]![theme];
  const lower = SKY_STOPS[upperIndex - 1]!;
  const upper = SKY_STOPS[upperIndex]!;
  const fraction = (elevation - lower.elevation) / (upper.elevation - lower.elevation);
  return {
    sky: mixColor(lower[theme].sky, upper[theme].sky, fraction),
    horizon: mixColor(lower[theme].horizon, upper[theme].horizon, fraction),
    haze: mixColor(lower[theme].haze, upper[theme].haze, fraction),
  };
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** Only the global 3D light and sky are changed; text and layer paints stay as the theme defines them. */
export function solarStyle(sun: SunPosition, dark: boolean, reducedMotion: boolean): {
  light: LightSpecification; sky: SkySpecification;
} {
  const transition = { duration: reducedMotion ? 0 : 600, delay: 0 };
  // The upper edge of the Sun is visible at a geometric elevation of roughly
  // -0.83°. Fade in direct light over the first few degrees above the horizon.
  const daylight = clamp((sun.elevation + 0.83) / 4, 0, 1);
  const twilightWarmth = clamp((15 - sun.elevation) / 15, 0, 1)
    * clamp((sun.elevation + 6) / 6, 0, 1);
  const colors = skyColors(sun.elevation, dark);
  return {
    light: {
      anchor: 'map',
      // MapLibre's third component is the angle down from the zenith. A sun
      // below the horizon gives no direct illumination (intensity fades to zero).
      position: [1.15, sun.azimuth, 90 - Math.max(0, sun.elevation)],
      color: mixColor('#ffffff', '#ffd2ab', twilightWarmth),
      intensity: 0.65 * daylight,
      'position-transition': transition,
      'color-transition': transition,
      'intensity-transition': transition,
    },
    sky: {
      'sky-color': colors.sky,
      'horizon-color': colors.horizon,
      'fog-color': colors.haze,
      'sky-horizon-blend': 0.55,
      'horizon-fog-blend': 0.25,
      // Keep the haze in the sky gradient, with no extra fog pass on terrain
      // that could wash out campus labels or add work during map rendering.
      'fog-ground-blend': 1,
      'atmosphere-blend': 0,
      'sky-color-transition': transition,
      'horizon-color-transition': transition,
      'fog-color-transition': transition,
    },
  };
}

interface LightingMap {
  getPitch(): number;
  getLight(): LightSpecification;
  getSky(): SkySpecification | undefined;
  setLight(light: LightSpecification): unknown;
  setSky(sky: SkySpecification | undefined): unknown;
}

/** One update a minute while tilted, none while flat or using a fixed preview time. */
export class SolarLighting {
  private ready = false;
  private active = false;
  private timer?: ReturnType<typeof setInterval>;
  private originalLight: LightSpecification = DEFAULT_LIGHT;
  private originalSky?: SkySpecification;
  private readonly map: LightingMap;
  private readonly preferences: () => { dark: boolean; reducedMotion: boolean };
  private readonly previewTime: number | null;
  private readonly now: () => number;

  constructor(
    map: LightingMap,
    preferences: () => { dark: boolean; reducedMotion: boolean },
    previewTime: number | null,
    now = Date.now,
  ) {
    this.map = map;
    this.preferences = preferences;
    this.previewTime = previewTime;
    this.now = now;
  }

  /** Called before replacing a style or removing the map. */
  styleChanging(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.ready = false;
    this.active = false;
  }

  /** Capture the new style's defaults, then reapply the effect if it is tilted. */
  styleLoaded(basemap: boolean): void {
    this.styleChanging();
    if (!basemap) return;
    this.originalLight = { ...DEFAULT_LIGHT, ...this.map.getLight() };
    this.originalSky = this.map.getSky();
    this.ready = true;
    this.pitchChanged();
  }

  pitchChanged(): void {
    if (!this.ready) return;
    const tilted = this.map.getPitch() > 0;
    if (tilted === this.active) return;
    this.active = tilted;
    if (tilted) {
      this.refresh();
      if (this.previewTime === null) this.timer = setInterval(() => this.refresh(), UPDATE_INTERVAL);
    } else {
      clearInterval(this.timer);
      this.timer = undefined;
      const instant = { duration: 0, delay: 0 };
      this.map.setLight({ ...this.originalLight, 'position-transition': instant, 'color-transition': instant, 'intensity-transition': instant });
      this.map.setSky(this.originalSky);
    }
  }

  refresh(): void {
    if (!this.active) return;
    const { dark, reducedMotion } = this.preferences();
    const { light, sky } = solarStyle(sunPosition(new Date(this.previewTime ?? this.now())), dark, reducedMotion);
    this.map.setLight(light);
    this.map.setSky(sky);
  }
}
