import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolvePlaceId, validateRetiredPlaceIds } from '../src/place-ids.ts';
import { formatPlaces, type Place } from '../src/places.ts';

test('resolves current and old ids, including chains and removals', () => {
  const active = new Set(['library']);
  const retired = {
    libraryy: 'old-library',
    'old-library': 'library',
    'old-stop': 'bus-stop',
    'bus-stop': { reason: 'Closed permanently' },
  };
  assert.deepEqual(validateRetiredPlaceIds(retired, active), []);
  assert.equal(resolvePlaceId('library', active, retired), 'library');
  assert.equal(resolvePlaceId('libraryy', active, retired), 'library');
  assert.equal(resolvePlaceId('old-stop', active, retired), undefined);
  assert.equal(resolvePlaceId('bus-stop', active, retired), undefined);
  assert.equal(resolvePlaceId('constructor', active, retired), undefined);
});

test('rejects malformed retirement records, reused ids, missing targets and cycles', () => {
  const active = new Set(['library']);
  assert.match(validateRetiredPlaceIds([], active).join('\n'), /Expected an object/);
  assert.match(validateRetiredPlaceIds({ 'bad key': 'library' }, active).join('\n'), /hyphen-separated/);
  assert.match(validateRetiredPlaceIds({ old: { reason: ' ' } }, active).join('\n'), /non-empty/);
  assert.match(validateRetiredPlaceIds({ library: 'elsewhere' }, active).join('\n'), /"library" is retired/);
  assert.match(validateRetiredPlaceIds({ old: 'missing' }, active).join('\n'), /"old".*missing place id "missing"/);
  assert.match(validateRetiredPlaceIds({ old: 'older', older: 'old' }, active).join('\n'), /"old".*cycle/);
  assert.match(validateRetiredPlaceIds({ old: 'old' }, active).join('\n'), /"old".*cycle/);
  assert.equal(resolvePlaceId('old', active, { old: 'old' }), undefined);
});

function place(id: string, name = id, lng = 77.8948): Place {
  return {
    type: 'Feature',
    properties: { id, name, category: 'academic' },
    geometry: { type: 'Point', coordinates: [lng, 29.8653] },
  };
}

test('checks place id history against the PR base snapshot and works without git history', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'naksha-ids-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  for (const name of ['package.json', 'src', 'scripts', 'data']) {
    cpSync(new URL(`../${name}`, import.meta.url), join(repo, name), { recursive: true });
  }

  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  const check = (...args: string[]) => spawnSync(process.execPath, ['scripts/check-data.ts', ...args], {
    cwd: repo,
    encoding: 'utf8',
  });
  const writePlaces = (...features: Place[]) => writeFileSync(join(repo, 'data/places.geojson'), formatPlaces({
    type: 'FeatureCollection', features,
  }));
  const retired = join(repo, 'data/retired-place-ids.json');

  const offline = check();
  assert.equal(offline.status, 0, offline.stderr);
  writeFileSync(retired, '{');
  const malformed = check();
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /retired-place-ids.json is not valid JSON/);

  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Naksha tests');
  git('config', 'user.email', 'naksha-tests@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.autocrlf', 'false');
  writePlaces(place('library'), place('old-gate'));
  rmSync(retired);
  git('add', 'data/places.geojson');
  git('commit', '-qm', 'Starting places before the retirement file existed');

  git('switch', '-qc', 'pr');
  writeFileSync(retired, '{}\n');
  git('add', 'data/retired-place-ids.json');
  git('commit', '-qm', 'Add retirement file on the PR');

  git('switch', '-q', 'main');
  writePlaces(place('library'), place('old-gate'), place('new-on-main'));
  git('commit', '-qam', 'Main adds a place after the PR branches off');
  git('merge', '--no-ff', '--no-edit', 'pr');

  const behind = check('--base', 'HEAD^1');
  assert.equal(behind.status, 0, behind.stderr);

  writePlaces(place('library', 'Library West', 77.8949), place('old-gate'), place('new-on-main'), place('added-in-pr'));
  const updated = check('--base', 'HEAD^1');
  assert.equal(updated.status, 0, updated.stderr);

  writePlaces(place('library-west'), place('new-on-main'));
  const missing = check('--base', 'HEAD^1');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /"library" disappeared.*retired-place-ids.json/);
  assert.match(missing.stderr, /"old-gate" disappeared.*retired-place-ids.json/);

  writeFileSync(retired, JSON.stringify({ library: 'library-west', 'old-gate': { reason: 'Closed' } }));
  const intentional = check('--base', 'HEAD^1');
  assert.equal(intentional.status, 0, intentional.stderr);
  git('add', 'data');
  git('commit', '-qm', 'Publish the retirements');

  writePlaces(place('library-west'), place('new-on-main'), place('library'));
  writeFileSync(retired, '{}\n');
  const discarded = check('--base', 'HEAD');
  assert.equal(discarded.status, 1);
  assert.match(discarded.stderr, /Retired place id "library" must stay/);
  assert.match(discarded.stderr, /Retired place id "old-gate" must stay/);
});
