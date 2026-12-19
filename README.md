# Naksha

Naksha (नक्शा, "map") is an open, interactive map of IIT Roorkee, built on [OpenStreetMap](https://www.openstreetmap.org) and kept up to date by students.

Click a dot to see what a place is. Right now the map has 15 places: the Main Building, the library, LHC, a few bhawans, the hospital and so on. The rest of the campus is waiting for you.

## Where it's going

Freshers in their first week, parents on convocation day and anyone hunting for a department should be able to open one link and find their way. IMG's own apps will link to it too, so an event's venue opens straight on its spot on the map.

On the way there: search that knows what "MB" and "LHC" mean, Hindi names, walking directions, stair-free routes, dark mode and offline use. Each of these is an issue you can pick up.

## Run it locally

You need Node.js 22.18 or newer (24 recommended).

```sh
npm install
npm run dev
```

Then open the link it prints, usually http://localhost:5173.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the map with live reload |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the TypeScript |
| `npm run check-data` | Checks `data/places.geojson` |
| `npm run check-osm` | Compares mapped places with live OpenStreetMap data, without writing to the map |
| `npm run fix-data` | Rewrites `data/places.geojson` in its standard layout |
| `npm run build` | Builds the site into `dist/` |
| `npm run build:map` | Rebuilds the campus tiles and fonts in `public/map/` |
| `npm run check:map` | Checks a local copy of the basemap |

## Reviewing OpenStreetMap changes

Run `npm run check-osm` with an internet connection. The checker batches relations, ways and nodes, including their geometry. It skips places without an `osm` reference. A report lists deleted features, different or missing names and dots over 30 metres from a feature. This tolerance allows for slightly offset entrances and courtyards. Distance is measured to the nearest point on the feature, so a dot inside a large stadium counts as zero.

To accept a name difference, check the linked feature and add its exact pair to [data/osm-names.json](data/osm-names.json), for example:

```json
"node/2932748672": { "local": "Post Office", "osm": "Post Office IITR" }
```

Use `null` for a missing OSM name. If either name changes and the two still differ, it appears again. Delete obsolete entries when the names agree or a reference changes. This list never suppresses distance or deletion warnings.

On Mondays at 03:23 UTC, **Check OpenStreetMap** creates, updates or reopens a single tracking issue when there are findings. A clean check closes it. Failed or incomplete lookups exit nonzero and leave the issue untouched. Manual runs and pushes changing the checker on a fork only produce a run summary. Tests use saved responses and run offline.

## How it fits together

- `data/places.geojson` holds every place: an id, a name, a category, a point and, where there is one, the matching OpenStreetMap feature.
- `src/categories.ts` lists the categories and their colours.
- `src/places.ts` checks the data. CI runs it on every pull request.
- `src/main.ts` draws the places with [MapLibre GL JS](https://maplibre.org). `src/basemap.ts` styles the OpenStreetMap tiles served alongside the site. The category icons come from `src/categories.ts`.

There's no backend and no database. The site is static files on GitHub Pages.

### Preview solar lighting

When the map is tilted, the sky and 3D building lighting follow the current time in Roorkee. Append `?time=2026-12-20T17:30` to preview a fixed time in IST. Remove the parameter to return to the live clock. You can also switch the map's light or dark theme independently.

The sun position is calculated locally using the [NOAA solar calculator method](https://gml.noaa.gov/grad/solcalc/calcdetails.html), so no extra library or network request is needed. Tests compare its azimuth and elevation against NASA JPL Horizons for multiple dates and times.

## Rebuild the background map

For ordinary development, Vite uses the published Naksha tiles unless you have a local copy.
To make your own, run `npm ci` first. On Linux or WSL you need curl, Osmium and Tippecanoe.
With [micromamba](https://mamba.readthedocs.io/en/latest/installation/micromamba-installation.html), install the same versions as CI once:

```sh
micromamba create -y -n naksha-map -c conda-forge osmium-tool=1.19.1 tippecanoe=2.79.0
micromamba activate naksha-map
```

Then rebuild with one command:

```sh
npm run build:map
```

This downloads [Geofabrik's Central Zone extract](https://download.geofabrik.de/asia/india/central-zone/) (about 350 MB). Set `OSM_PBF` to an existing regional `.osm.pbf` to reuse it. Osmium keeps complete ways around campus, including the pan margin and an extra buffer defined in `src/campus.ts`. Tippecanoe writes uncompressed vector tiles for zooms 14–17. MapLibre reuses zoom 17 above that. Restart Vite after rebuilding to use the local files. `npm run build` copies them into `dist/map/`.

### Publishing

The Publish site workflow pushes the built site to the `gh-pages` branch, so keep **Settings → Pages → Source** on that branch. It builds tiles on first use, on Sundays and on manual runs. It decodes the tiles at every zoom, checks feature counts, five campus landmarks, fonts and a 10 MB limit before publishing. A failed check leaves the deployed site alone.

The checked `map.tar.gz` is a versioned GitHub prerelease asset. Regular deployments reuse it. The `gh-pages` branch holds the site with its `map/` directory, and the `pr-<number>/` previews, which share that map. Keep generated files out of commits. To inspect an older bundle, extract its archive into `public/` and run `npm run check:map`.

## Contributing

This repo is part of MergeFest by IMG, IIT Roorkee. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Use the place data in your app

Other apps can fetch the places and categories from two fixed addresses:

- https://imgiitroorkee.github.io/mergefest-naksha/places.geojson: every place, as GeoJSON
- https://imgiitroorkee.github.io/mergefest-naksha/categories.json: each category's `key`, `label` and `color`

Both are made from `data/places.geojson` and `src/categories.ts` on every build, so they're always up to date with the map. The build fails if the place data is broken, so a broken file is never published.

```js
const base = 'https://imgiitroorkee.github.io/mergefest-naksha';
const [places, categories] = await Promise.all([
  fetch(`${base}/places.geojson`).then((r) => r.json()),
  fetch(`${base}/categories.json`).then((r) => r.json()),
]);
for (const place of places.features) {
  console.log(place.properties.name, place.properties.category);
}
```

The place data comes from OpenStreetMap and is under the [Open Database License](https://opendatacommons.org/licenses/odbl/). If you use it, show "© OpenStreetMap contributors" where you show the data, and if you share a changed copy of the data, share it under the ODbL too.

## License

The code is under the [MIT License](LICENSE).

The light and dark styles are original to Naksha and use the same MIT license. The vector tiles are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), distributed under the ODbL. The Noto Sans Medium glyphs come from [Protomaps basemaps-assets](https://github.com/protomaps/basemaps-assets/tree/028c18f713baecad011301ff7a69acc39bcc2ae7/fonts). The build includes their SIL Open Font License in `map/fonts/OFL.txt`.

The place data in `data/` comes from OpenStreetMap and is under the [Open Database License](https://opendatacommons.org/licenses/odbl/) (ODbL), © OpenStreetMap contributors. See [data/README.md](data/README.md).
