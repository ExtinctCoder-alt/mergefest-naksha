import { osmUrl } from './osm.ts';
import type { Place } from './places.ts';

const ISSUE_BASE_URL = 'https://github.com/IMGIITRoorkee/mergefest-naksha/issues/new';

/**
 * Builds a pre-filled GitHub issue URL using the field IDs from
 * `.github/ISSUE_TEMPLATE/place.yml`.
 */
export function buildReportIssueUrl(place: Place): string {
  const { id, name, osm } = place.properties;
  const [lng, lat] = place.geometry.coordinates;
  const osmHref = osmUrl(osm);

  const detailLines = [
    `ID: ${id}`,
    `Coordinates: ${lat}, ${lng}`,
    ...(osmHref !== undefined ? [`OpenStreetMap: ${osmHref}`] : []),
  ];

  const url = new URL(ISSUE_BASE_URL);
  url.searchParams.set('template', 'place.yml');
  url.searchParams.set('title', `Wrong or missing place: ${name}`);
  url.searchParams.set('place', name);
  url.searchParams.set('details', `${detailLines.join('\n')}\n\nWhat needs fixing:\n`);

  return url.toString();
}
