export const BASEMAP_TIMEOUT = 10_000;
const RETRY_DELAY = 5_000;
export const FALLBACK_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: 'background', type: 'background' as const, paint: { 'background-color': '#e9e6df' } }],
};

export function fallbackPlaceNames(places: { features: { properties: { name: string } }[] }): string[] {
  return places.features.map(({ properties }) => properties.name);
}

interface ContextEvents {
  on(type: 'webglcontextlost' | 'webglcontextrestored', listener: () => void): unknown;
  once(type: 'render', listener: () => void): unknown;
  off(type: 'render', listener: () => void): unknown;
}

/** Ignore brief interruptions. MapLibre restores the context before it can draw again. */
export function watchMapContext(map: ContextEvents, setTextView: (visible: boolean) => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let visible = false;
  const resume = () => {
    clearTimeout(timer);
    timer = undefined;
    if (visible) setTextView(false);
    visible = false;
  };
  map.on('webglcontextlost', () => {
    map.off('render', resume);
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      visible = true;
      setTextView(true);
    }, 1500);
  });
  map.on('webglcontextrestored', () => map.once('render', resume));
}

type Hideable = { hidden: HTMLElement['hidden'] };

export interface MapToolbar {
  /** Buttons that only work with the map. */
  buttons: readonly Hideable[];
  openNowNote: Hideable;
}

/** Shows the toolbar for the map, or for the text view. `openNow` is whether that filter is on. */
export function syncMapToolbar(toolbar: MapToolbar, hasMap: boolean, openNow: boolean): void {
  for (const button of toolbar.buttons) button.hidden = !hasMap;
  toolbar.openNowNote.hidden = !hasMap || !openNow;
}

/** Either of two independent campus tiles is enough to establish availability. */
export async function checkTileAvailability(urls: URL[], signal: AbortSignal, request = fetch): Promise<void> {
  const probes = new AbortController();
  const cancel = () => probes.abort(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await Promise.any(urls.map(async (url) => {
      const response = await request(url, { signal: probes.signal });
      const isHtml = response.headers.get('content-type')?.includes('text/html');
      if (!response.ok || isHtml || !(await response.arrayBuffer()).byteLength) throw new Error('Campus tile unavailable');
    }));
  } finally {
    // The other sample may still be pending. We no longer need it.
    probes.abort();
    signal.removeEventListener('abort', cancel);
  }
}

export function ensurePlaceLayers<TSource, TLayer extends { id: string }>(
  hasSource: () => boolean,
  addSource: (source: TSource) => void,
  hasLayer: (id: string) => boolean,
  addLayer: (layer: TLayer) => void,
  source: TSource,
  layers: TLayer[],
): void {
  if (!hasSource()) addSource(source);
  layers.forEach((layer) => {
    if (!hasLayer(layer.id)) addLayer(layer);
  });
}

export interface BasemapLoaderOptions<TStyle> {
  fetchStyle(signal: AbortSignal): Promise<TStyle>;
  applyStyle(style: TStyle, signal: AbortSignal): Promise<void>;
  restoreFallback(): void;
  setError(visible: boolean): void;
  setBusy?(busy: boolean): void;
  requestTimeout?: number;
  styleTimeout?: number;
  retryDelay?: number | false;
}

export class BasemapLoader<TStyle> {
  private attempt = 0;
  private controller?: AbortController;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private readonly options: BasemapLoaderOptions<TStyle>;

  constructor(options: BasemapLoaderOptions<TStyle>) {
    this.options = options;
  }

  async load(): Promise<boolean> {
    const attempt = ++this.attempt;
    clearTimeout(this.retryTimer);
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.options.restoreFallback();
    this.options.setBusy?.(true);

    let timer: ReturnType<typeof setTimeout> | undefined;
    return new Promise<boolean>((resolve) => {
      const warn = () => {
        if (attempt !== this.attempt) return;
        this.options.setError(true);
        this.options.setBusy?.(false);
        resolve(false);
      };
      const wait = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(warn, ms);
      };
      controller.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve(false);
      }, { once: true });
      wait(this.options.requestTimeout ?? BASEMAP_TIMEOUT);
      // A timeout reports the problem but does not cancel a slow request. The
      // same attempt may still recover; a real rejection schedules a new try.
      void (async () => {
        try {
          const style = await this.options.fetchStyle(controller.signal);
          if (attempt !== this.attempt) return;
          wait(this.options.styleTimeout ?? BASEMAP_TIMEOUT);
          await this.options.applyStyle(style, controller.signal);
          if (attempt !== this.attempt) return;
          this.options.setError(false);
          resolve(true);
        } catch {
          if (attempt !== this.attempt) return;
          this.options.restoreFallback();
          warn();
          if (this.options.retryDelay !== false) {
            this.retryTimer = setTimeout(() => void this.load(), this.options.retryDelay ?? RETRY_DELAY);
          }
        } finally {
          clearTimeout(timer);
          if (attempt === this.attempt) {
            this.controller = undefined;
            this.options.setBusy?.(false);
          }
        }
      })();
    });
  }
}

export function supportsWebGL2(createCanvas: () => { getContext(type: string): unknown }): boolean {
  return Boolean(createCanvas().getContext('webgl2'));
}
