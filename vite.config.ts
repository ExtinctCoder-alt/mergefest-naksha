import { indoorFiles } from './scripts/indoor.ts';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { categoriesJson, checkedPlaces, eventFiles } from './src/public-data.ts';

const PLACES_FILE = new URL('./data/places.geojson', import.meta.url);
const EVENTS_FILE = new URL('./data/events.json', import.meta.url);

// Links in the event files are read outside the site, so they need its full address.
const publishedSite = 'https://imgiitroorkee.github.io/mergefest-naksha/';

const CONTENT_TYPES: Record<string, string> = {
  geojson: 'application/geo+json',
  json: 'application/json',
  ics: 'text/calendar; charset=utf-8',
};

// The files other apps can fetch, by name. Made fresh each time, so edits to the data show up.
function publicFiles(): Record<string, string> {
  const places = readFileSync(PLACES_FILE, 'utf8');
  return {
    ...indoorFiles(JSON.parse(places)),
    'places.geojson': checkedPlaces(places),
    'categories.json': JSON.stringify(categoriesJson(), null, 2) + '\n',
    ...eventFiles(readFileSync(EVENTS_FILE, 'utf8'), places, publishedSite, new Date()),
  };
}

// Publishes the files above at fixed addresses next to index.html.
function publicData(): Plugin {
  return {
    name: 'public-data',

    // npm run dev: answer /places.geojson, /events.ics and the others directly.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = new URL(req.url ?? '/', 'http://localhost').pathname.slice(1);
        let files: Record<string, string>;
        try {
          files = publicFiles();
        } catch (error) {
          return next(error);
        }
        const body = files[name];
        if (body === undefined) return next();
        res.setHeader('Content-Type', CONTENT_TYPES[name.slice(name.lastIndexOf('.') + 1)]!);
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(body);
      });
    },

    // npm run build (and PR previews): write the files into dist/. A throw here fails the build.
    generateBundle() {
      for (const [fileName, source] of Object.entries(publicFiles())) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

// Starts downloading MapLibre with the page, instead of only once main.ts has run.
function preloadMapLibre(): Plugin {
  let base = '/';
  return {
    name: 'preload-maplibre',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { path, bundle }) {
        if (path !== '/index.html') return [];
        const chunk = Object.values(bundle ?? {}).find((item) => item.type === 'chunk' && item.name === 'maplibre');
        // `npm run dev` has no bundle.
        if (!chunk) return [];
        // The library itself is in a file of its own, which print-map.ts and place-editor.ts share.
        const files = chunk.type === 'chunk' ? [chunk.fileName, ...chunk.imports] : [];
        return files.map((file) => ({
          tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: base + file }, injectTo: 'head' as const,
        }));
      },
    },
  };
}

const publishedMap = `${publishedSite}map/`;
const mapBase = process.env.VITE_MAP_BASE || (existsSync('public/map/fonts/OFL.txt') ? '' : publishedMap);
const mapCacheName = (() => {
  if (process.env.VITE_MAP_CACHE_NAME) return process.env.VITE_MAP_CACHE_NAME;
  if (existsSync('public/map/inputs.sha256')) {
    const inputsHash = readFileSync('public/map/inputs.sha256', 'utf8').trim();
    const sourceMeta = existsSync('public/map/source.json') ? readFileSync('public/map/source.json', 'utf8').trim() : '';
    const digest = createHash('sha256').update(inputsHash + '\0' + sourceMeta).digest('hex').slice(0, 12);
    return `naksha-map-${digest}`;
  }
  const tileVersion = process.env.PLACE_TILE_CACHE_VERSION;
  if (tileVersion && tileVersion !== 'published-map' && tileVersion !== 'local') {
    const digest = createHash('sha256').update(tileVersion).digest('hex').slice(0, 12);
    return `naksha-map-${digest}`;
  }
  return 'naksha-map-v1';
})();

export default defineConfig({
  plugins: [
    publicData(),
    preloadMapLibre(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'Naksha · IIT Roorkee campus map',
        short_name: 'Naksha',
        description: 'Naksha: an open map of IIT Roorkee, built on OpenStreetMap by students.',
        theme_color: '#1b435e',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico,webmanifest}', 'assets/*.json', 'indoor/*.json'],
        globIgnores: ['map/**'],
        clientsClaim: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/pr-\d+(\/|$)/, /\.\w+$/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => (url.origin === self.location.origin || url.hostname.endsWith('.github.io')) && url.pathname.includes('/map/'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: mapCacheName,
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  define: {
    'import.meta.env.VITE_MAP_BASE': JSON.stringify(mapBase),
    'import.meta.env.VITE_MAP_CACHE_NAME': JSON.stringify(mapCacheName),
  },
  build: {
    // MapLibre alone is about 1 MB (300 KB gzipped); that's expected.
    chunkSizeWarningLimit: 1200,
    // The map, and the page that makes printable QR cards.
    rollupOptions: { input: ['index.html', 'cards.html'] },
  },
});
