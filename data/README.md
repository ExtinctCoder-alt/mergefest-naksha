# Map data

`places.geojson` lists the places shown on the map, one per line:

```json
{"type":"Feature","properties":{"id":"central-library","name":"Mahatma Gandhi Central Library","category":"academic","osm":"way/289730185"},"geometry":{"type":"Point","coordinates":[77.894801,29.865321]}}
```

| Field | Required | What it is |
| --- | --- | --- |
| `id` | yes | Lowercase words joined by hyphens, unique, e.g. `central-library`. Other apps will link to places by id, so don't rename one once it's merged. |
| `name` | yes | The full name, as written on the building or the institute website. |
| `category` | yes | One of the keys in [`src/categories.ts`](../src/categories.ts). |
| `aliases` | no | Campus nicknames such as `["MGCL"]`. Different places cannot share an alias, even if the spelling uses different case, spaces or dots. |
| `osm` | no | The matching OpenStreetMap feature: `node/…`, `way/…` or `relation/…`. |
| `opening_hours` | no | OpenStreetMap opening hours string, e.g. `Mo-Fr 09:00-17:00` or `24/7`. |
| `importance` | no | Optional label priority from `1` (most prominent, shown from zoom 14) to `3` (shown from zoom 15). When omitted, the category default is used. |
| `coordinates` | yes | `[longitude, latitude]`. Longitude comes **first** (about 77.89 on campus). |

When adding a new line, the order doesn't matter — `npm run check-data` tells you if anything is wrong, and `npm run fix-data` sorts places by `id` and puts the file in its standard layout.

## Retiring a place id

Keep the `id` when you change a place's name or coordinates. If you need to correct an id or remove a place, record the old id in [`retired-place-ids.json`](retired-place-ids.json) in the same pull request. Use a replacement id for a correction and a `reason` for a removal.

```json
{
  "libary-annex": "library-annex",
  "old-bus-stop": { "reason": "The stop was permanently closed." }
}
```

Keep retired ids in the file permanently. A replacement can point to another retired id if it was renamed later. The chain must end at a current place or a recorded removal. The map's `resolvePlaceId` follows the chain and returns `undefined` for a removal or an unknown id.

`npm run check-data` validates both files offline. In pull requests, CI also compares the merged data with the base branch snapshot to catch ids and retirement entries that disappear. To run that comparison locally, use `npm run check-data -- --base <git-ref>` with the base snapshot available in your checkout.
## Campus outline

[`campus-boundary.json`](campus-boundary.json) stores IIT Roorkee's campus outline as GeoJSON. It follows the ordered nodes of [OpenStreetMap way 52435788](https://www.openstreetmap.org/way/52435788), fetched with the OSM API's `way/{id}/full.json` endpoint. The map uses this polygon for place validation and to fade the area outside the campus. Places up to 15 m outside the line are accepted for gates; farther outside points are reported with their approximate distance in metres.

To refresh the outline from OpenStreetMap, run `npm run update-campus-boundary` from the repository root. Review the GeoJSON diff and check the map before committing. The updater needs an internet connection. The source data is © OpenStreetMap contributors and available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

## Where the data may come from

- **OpenStreetMap.** Find the place on [openstreetmap.org](https://www.openstreetmap.org), click it, and the URL shows its type and id (`/way/289730185`). Right-click the building and choose "Show address" to get its latitude and longitude.
- **Your own visit.** Stand at the place and read the coordinates off your phone's GPS.

**Never copy positions, names or outlines from Google Maps, Bing, Apple Maps or any other map.** Their licences don't allow it, and it would put the whole dataset at risk. If OpenStreetMap is missing something, you can add it there yourself: that's an open-source contribution too.

## What belongs on the map

Places any student or visitor can walk up to: departments, lecture halls, bhawans (the building, not rooms in it), eateries, shops, banks, ATMs, sports grounds, gates and landmarks.

Leave out security posts, restricted labs, server rooms, hostel room numbers and private homes, including faculty and staff residences.

## License

This data is derived from OpenStreetMap and is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © OpenStreetMap contributors. Anyone who reuses it must credit OpenStreetMap and share changes to the data under the same licence.
