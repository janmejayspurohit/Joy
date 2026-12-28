import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isNewer, RELEASES, unseenReleases } from '../core/releases.ts';

const versions = (...given) => unseenReleases(...given).map(({ version }) => version);

test('versions compare by number', () => {
  assert.deepEqual([['0.10.0', '0.9.9'], ['1.0.0', '1.0.0'], ['0.9.9', '0.10.0'], ['1.0.1', '1.0.0']].map((pair) => isNewer(...pair)), [true, false, false, true]);
});

test('an update shows what is new in every version it skipped, and nothing twice', () => {
  assert.deepEqual(versions('0.2.2', '0.2.0'), ['0.2.2', '0.2.1']);
  assert.deepEqual(versions('0.2.1', '0.2.0'), ['0.2.1'], 'nothing from a later version');
  assert.deepEqual(versions('0.2.2', '0.2.2'), []);
  assert.deepEqual(versions('0.2.1', '0.2.2'), [], 'nothing after going back');
  assert.deepEqual(versions('0.2.2', null), ['0.2.2']);
});

test('the version being built says what is new, and the list runs from new to old', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(RELEASES.some((release) => release.version === version && release.notes.length), `core/releases.ts says nothing about ${version}`);
  RELEASES.slice(1).forEach((release, index) => assert.ok(isNewer(RELEASES[index].version, release.version)));
});
