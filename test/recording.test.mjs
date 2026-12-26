import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Recording } from '../shell/recording.ts';

const STARTED = new Date(2026, 11, 25, 20, 46, 9);

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'joy-recording-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a recording keeps finished phrases, the last unfinished one, and none of the drafts before it', async (t) => {
  const dir = join(folder(t), 'Joy Recordings');
  const words = new Recording(dir, 'unused', STARTED);
  for (const [text, final] of [['Hell', false], ['Hello there.', true], [' ', true], ['and so', false], ['and so on', false]]) words.hear(text, final);
  const path = await words.finish();
  assert.equal(path, join(dir, '2026-12-25 20.46.09.txt'));
  assert.equal(readFileSync(path, 'utf8'), 'Hello there. and so on\n');
});

test('a silent recording leaves no file', async (t) => {
  const dir = folder(t);
  assert.equal(await new Recording(dir, dir, STARTED).finish(), undefined);
  assert.deepEqual(readdirSync(dir), []);
});

test('a recording that cannot be saved in its folder is saved in the other one', async (t) => {
  const dir = folder(t);
  writeFileSync(join(dir, 'blocked'), '');
  const words = new Recording(join(dir, 'blocked'), join(dir, 'fallback'), STARTED);
  words.hear('Kept.', true);
  const path = await words.finish();
  assert.equal(path, join(dir, 'fallback', '2026-12-25 20.46.09.txt'));
  assert.equal(readFileSync(path, 'utf8'), 'Kept.\n');
});
