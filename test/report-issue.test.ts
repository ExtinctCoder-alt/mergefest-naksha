import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Place } from '../src/places.ts';
import { buildReportIssueUrl } from '../src/report-issue.ts';

describe('buildReportIssueUrl', () => {
  it('fills title, place, id, coordinates, and OpenStreetMap link when osm is present', () => {
    const place: Place = {
      type: 'Feature',
      properties: {
        id: 'electrical-engineering',
        name: 'Department of Electrical Engineering',
        category: 'academic',
        osm: 'way/289730185',
      },
      geometry: {
        type: 'Point',
        coordinates: [77.896543, 29.864321],
      },
    };

    const url = new URL(buildReportIssueUrl(place));
    assert.equal(
        url.origin + url.pathname,
        'https://github.com' + '/IMGIITRoorkee/mergefest-naksha/issues/new',
    );
    assert.equal(url.searchParams.get('template'), 'place.yml');
    assert.equal(url.searchParams.get('title'), 'Wrong or missing place: Department of Electrical Engineering');
    assert.equal(url.searchParams.get('place'), 'Department of Electrical Engineering');

    const details = url.searchParams.get('details') ?? '';
    assert.match(details, /ID: electrical-engineering/);
    assert.match(details, /Coordinates: 29\.864321, 77\.896543/);
    assert.match(details, /https:\/\/www\.openstreetmap\.org\/way\/289730185/);
  });

  it('omits OpenStreetMap link when osm is absent', () => {
    const place: Place = {
      type: 'Feature',
      properties: {
        id: 'main-gate',
        name: 'Main Gate',
        category: 'landmark',
      },
      geometry: {
        type: 'Point',
        coordinates: [77.891234, 29.861234],
      },
    };

    const url = new URL(buildReportIssueUrl(place));
    const details = url.searchParams.get('details') ?? '';
    assert.match(details, /ID: main-gate/);
    assert.doesNotMatch(details, /openstreetmap\.org/);
  });

  it('preserves &, #, quotes, and Hindi characters through URL encoding', () => {
    const trickyName = 'A & B #1 "Canteen" — भोजनालय';
    const place: Place = {
      type: 'Feature',
      properties: {
        id: 'ab-canteen',
        name: trickyName,
        category: 'student-life',
      },
      geometry: {
        type: 'Point',
        coordinates: [77.895, 29.865],
      },
    };

    const rawUrl = buildReportIssueUrl(place);
    assert.doesNotMatch(rawUrl, /#1/);

    const parsed = new URL(rawUrl);
    assert.equal(parsed.searchParams.get('place'), trickyName);
    assert.equal(parsed.searchParams.get('title'), `Wrong or missing place: ${trickyName}`);
  });

  it('uses field IDs that exist in .github/ISSUE_TEMPLATE/place.yml', () => {
    const templateText = readFileSync(new URL('../.github/ISSUE_TEMPLATE/place.yml', import.meta.url), 'utf8');
    const templateIds = new Set(
      [...templateText.matchAll(/^\s*id:\s*([a-zA-Z0-9_-]+)\s*$/gm)].map((match) => match[1]),
    );

    const samplePlace: Place = {
      type: 'Feature',
      properties: {
        id: 'test-place',
        name: 'Test Place',
        category: 'academic',
        osm: 'node/12345',
      },
      geometry: {
        type: 'Point',
        coordinates: [77.89, 29.86],
      },
    };

    const url = new URL(buildReportIssueUrl(samplePlace));
    const reservedGitHubParams = new Set(['template', 'title', 'body', 'labels', 'assignees', 'projects', 'milestone']);

    for (const key of url.searchParams.keys()) {
      if (reservedGitHubParams.has(key)) continue;
      assert.ok(
        templateIds.has(key),
        `Query parameter "${key}" does not match any field id in .github/ISSUE_TEMPLATE/place.yml (${[...templateIds].join(', ')})`,
      );
    }
  });
});
