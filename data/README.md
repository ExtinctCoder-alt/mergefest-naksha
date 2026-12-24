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
| `keywords` | no | Search terms for a particular place, such as `["study space"]` for a library. Places can share keywords. Each must have at least three characters after ignoring dots and spaces. Put terms that describe a whole category in `src/categories.ts` instead. |
| `osm` | no | The matching OpenStreetMap feature: `node/…`, `way/…` or `relation/…`. |
| `buildings` | no | Every building of a place that has several, such as a hostel with separate blocks. See [Places with several buildings](#places-with-several-buildings). |
| `opening_hours` | no | OpenStreetMap opening hours string, e.g. `Mo-Fr 09:00-17:00`, `24/7` or `Mo-Sa 10:00-16:00; Sa[2,4] off; PH off`. `off` closes a day, `Sa[2,4]` is the 2nd and 4th Saturday (`[-1]` is the last), and `PH` means the dates in `data/holidays.json`. Without a `PH` rule, the app says the hours may differ on those dates. |
| `importance` | no | Optional label priority from `1` (most prominent, shown from zoom 14) to `3` (shown from zoom 15). When omitted, the category default is used. |
| `coordinates` | yes | `[longitude, latitude]`. Longitude comes **first** (about 77.89 on campus). |

When adding a new line, the order doesn't matter — `npm run check-data` tells you if anything is wrong, and `npm run fix-data` sorts places by `id` and puts the file in its standard layout.

## Places with several buildings

Selecting a place outlines the building its point is on. If the place has more, list them all in `buildings`, and they're outlined together:

```json
"osm": "way/408124389",
"buildings": ["way/408124389", "way/408124365", "way/408149333", "way/408149335", "way/408149336"]
```

- Use the `way/…` or `relation/…` of each building outline on OpenStreetMap, not of the grounds around them.
- Include the building in `osm` too, if it is one. Only the listed buildings are outlined.
- Confirm each one on OpenStreetMap, for example by its name or by the named hostel boundary it's inside, or by visiting. Being nearby isn't enough. Say in your pull request how you confirmed each.
- A building can belong to only one place, so no other place can list it or use it as its `osm`.
- The map finds buildings by id in its background tiles, which are rebuilt weekly. One that's new on OpenStreetMap shows up after the next rebuild, and until then the others are still outlined.

Leave `buildings` out for a place with a single building.

## Events

Use `data/events.json` for scheduled campus activities with a venue people can find on the map,
such as a workshop or an open mic. Leave out private gatherings, online-only events and permanent
place information. Check the time and venue with the organiser.

For example, to add a fictional open mic, copy the venue's `properties.id` from `places.geojson`
and enter both dates in Roorkee time (24-hour clock):

```sh
npm run add-event -- --place central-library --title "Open mic" --start "2026-12-20 18:00" --end "2026-12-20 20:00"
```

This writes the Indian Standard Time offset even if your computer uses a different time zone:

```json
[
  {"title":"Open mic","place":"central-library","start":"2026-12-20T18:00+05:30","end":"2026-12-20T20:00+05:30"}
]
```

- `id` is unique. `npm run add-event` generates it automatically. Keep it when correcting an event, and use a fresh ID for each new event.
- `title` is the event name. `place` must be an active place id.
- `start` and `end` are real dates and times with an explicit offset. For an event running past midnight,
  use the next day's date for the end. The end must be later than the start.
- `url` is optional. Pass `--url https://example.org/open-mic` to link to an event page.

The same title at the same place and start time counts as a duplicate, even if the end or link differs.
For another session, use its own start time. Keep one event per line, sorted by start time, then place id,
then title. Use `[]` when there are no events. Run `npm run check-data` to check edits and
`npm run fix-data` to repair layout and order. Review the diff before committing.

## Holidays

`data/holidays.json` lists the institute's holidays as `{ "date": "YYYY-MM-DD", "name": "…" }`, from the Institute Holiday Calendar on iitr.ac.in. Add next year's when it is published. Dates include the year, so an old list can't make a place look closed: places just show their usual hours.

## Closures

Use `data/closures.json` for a temporary closure. Check the location and dates with the security
office or the notice. Give each entry exactly one of `place` (a place ID from `places.geojson`)
or `line` (the closed stretch of a road or path). A line leaves nearby places open as usual.

Use a readable `title` identifying the place or stretch, a `reason`, and `start` and `end` in
Roorkee time with the `+05:30` offset. An optional notice `url` must start with `https://`.
Both entries below are examples.

```json
[
  {"title":"Main Gate closed","place":"main-gate","start":"2026-12-20T08:00+05:30","end":"2026-12-20T20:00+05:30","reason":"Event traffic","url":"https://example.com/notice"},
  {"title":"Thomson Marg, west stretch","line":[[77.89348,29.86600],[77.89439,29.86594]],"start":"2027-01-04T11:30+05:30","end":"2027-01-04T13:30+05:30","reason":"Event barriers"}
]
```

To trace a stretch, zoom in on Naksha and right-click the start (long-press on a phone).
The pin shows latitude first. Write `29.86600° N, 77.89348° E` as `[77.89348, 29.86600]`
in the file. Repeat at each bend and at the end, in order. Use at least two different points.
Run `npm run check-data` to catch mistakes, including segments that cut across the campus boundary.

Open **Closed** to select a notice. A place gets a red ring. A road gets a dashed line with
two end markers. Upcoming stretches appear when selected. Active stretches stay visible
until they end. Use `?date=2027-01-04` to review a whole day or `?time=2027-01-04T12:00`
to preview a moment. The time takes precedence for notices if both are present.

An event at a closed place gets a note like "Venue closed until 8:00 pm. Check with the organisers."
`npm run check-data` also prints a warning with the event and the closure. It still passes, as the
event may have been moved or cancelled, so check with the organisers and update the event.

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

[`campus-boundary.json`](campus-boundary.json) stores IIT Roorkee's campus outline as GeoJSON. It follows the ordered nodes of [OpenStreetMap way 52435788](https://www.openstreetmap.org/way/52435788), fetched with the OSM API's `way/{id}/full.json` endpoint. The map uses this polygon for place validation and to fade the area outside the campus. Places up to 15 m outside the line are accepted for gates; a small allow-list in `src/places.ts` (`NEIGHBOURING_PLACE_IDS`, currently `central-building-research-institute`) skips the campus-boundary check for neighbouring places while still requiring them to sit inside `MAP_BOUNDS`; farther outside points are reported with their approximate distance in metres.

To refresh the outline from OpenStreetMap, run `npm run update-campus-boundary` from the repository root. Review the GeoJSON diff and check the map before committing. The updater needs an internet connection. The source data is © OpenStreetMap contributors and available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

## Landmark models

[`landmark-outlines.json`](landmark-outlines.json) stores the OpenStreetMap outlines of the buildings listed in [`scripts/landmarks.ts`](../scripts/landmarks.ts), and of any `building:part` those entries use. Each listed building's outline has a `landmark` property with its name in the list. [`landmark-models.json`](landmark-models.json) holds the 3D pieces worked out from them: one polygon per line, each with the building's `osm` id, a `base` and `height` in metres above the ground, and a `tone`.

The map bundles the outlines and fetches the pieces as a separate file when it starts. Until the pieces arrive, or if they can't be loaded, the listed buildings are drawn flat at every zoom like any other building.

Run `npm run update-landmarks` to fetch the outlines again and work out the pieces, or `npm run update-landmarks -- --offline` after changing only the list. To add a building, see [Add a 3D landmark](../README.md#add-a-3d-landmark). Don't edit either file by hand: `npm test` fails if the pieces don't match the list and the saved outlines. Both files are derived from OpenStreetMap: © OpenStreetMap contributors, [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

## Where the data may come from

- **OpenStreetMap.** Find the place on [openstreetmap.org](https://www.openstreetmap.org), click it, and the URL shows its type and id (`/way/289730185`). Right-click the building and choose "Show address" to get its latitude and longitude.
- **Your own visit.** Stand at the place and read the coordinates off your phone's GPS.

**Never copy positions, names or outlines from Google Maps, Bing, Apple Maps or any other map.** Their licences don't allow it, and it would put the whole dataset at risk. If OpenStreetMap is missing something, you can add it there yourself: that's an open-source contribution too.

## What belongs on the map

Places any student or visitor can walk up to: departments, lecture halls, bhawans (the building, not rooms in it), eateries, shops, banks, ATMs, sports grounds, gates and landmarks.

Leave out security posts, restricted labs, server rooms, hostel room numbers and private homes, including faculty and staff residences.

## Photos

A place can have one photo, shown in its popup. Add it with:

```sh
npm run add-photo -- central-library ~/Downloads/library.jpg --by "Your name" --alt "Front entrance of the library"
```

This saves a copy of at most 100 KB in `public/photos/` with the location and other hidden data removed, and records it in `data/photos.json`. Commit only that copy, never the original. iPhone HEIC files need to be exported as JPEG first.

- Only use photos that you or another contributor took, shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Nothing from Google, Instagram or the institute's website.
- No recognisable faces or number plates.

## License

This data is derived from OpenStreetMap and is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © OpenStreetMap contributors. Anyone who reuses it must credit OpenStreetMap and share changes to the data under the same licence.

## Indoor room surveys

Use one file in `data/indoor/<place-id>.json` per mapped building. Match the
filename and `osm` reference to the same entry in `places.geojson`. For example,
[A.P.J. Abdul Kalam Block](indoor/apj-abdul-kalam-block.json) (New LHC) uses
`way/1080933906`. Gargi Block (LHC) uses `lecture-hall-complex` and `way/309750616`.
Keep test records like the [fictional example](../test/fixtures/sample-hall.json)
under `test/`.

1. Match the place to its building outline in OpenStreetMap. Project the
   outline locally with north up, then translate and scale it uniformly to fit
   a 100 by 100 square. Coordinates are [x, y] from the top left, increasing
   right and down. Repeat the first point to close the outline. Use the same
   reference frame on each floor. Include OpenStreetMap attribution.
2. You can map public lecture rooms from memory or by walking the corridors.
   Start at a public entrance and note the turns, which side each door is on
   and the order of the rooms. Rough positions are fine. Check uncertain
   details with classmates and leave out any room you can't confirm. Don't
   guess room numbers, use chatbot answers or trace floor plans. Leave out
   offices, server rooms and other restricted spaces.
3. In `floors`, give each floor a stable key and the label on its signs. Set
   `checked` to the date (YYYY-MM-DD) you last confirmed the layout with
   someone who knows the floor or checked it in person. Draw corridors as
   arrays of points. Each facility has a `kind` (stairs, lift, toilet,
   entrance or courtyard), a public label and an `at` point. Use a courtyard
   marker for an open-air area that helps people find their way. Record
   stairs on each floor.
   If you've confirmed there is no lift or toilet, list the missing kind
   in `absent`, for example
   `"absent": ["toilet"]`. An unchecked facility is not a confirmed absence.
   Never list a facility as both present and absent.
4. Each room needs a unique stable lowercase ID, label, aliases array, floor
   key, position, nearest public entrance and self-contained directions.
   If the number would cover a corridor, put `at` at the doorway inside
   the outline and set `labelAt` to a clear spot in the diagram. A line
   connects the label to the door.
   The entrance must exactly match an `entrance` facility label on any floor
   in this building. The search index uses the place name and aliases
   automatically, so “New LHC 005” and “APJ 005” find the same room.
   Numbered searches and queries containing “room” load
   the separate room index. A plain building search stays in place search.
5. For a correction, confirm the change, update the floor's date and edit
   the record in place. Keep a former number as an alias only while unused.
   Remove rooms that become private. Run `npm run check-data` and
   `npm run build`. The build regenerates `indoor/rooms.json` and individual
   layouts. Check the result by keyboard and on a phone in both views.
