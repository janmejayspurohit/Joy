import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { RotatingLog } from '../shell/rotatingLog.ts';

test('runtime logs keep one bounded prior file and order overlapping writes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'joy-runtime-log-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'core.log');
  const sink = new RotatingLog(path, 5);
  const finished = once(sink, 'finish');
  sink.write('abc');
  sink.write('defghijkl');
  sink.end('mn');
  await finished;
  assert.equal(readFileSync(path, 'utf8'), 'klmn');
  assert.equal(readFileSync(`${path}.1`, 'utf8'), 'fghij');
});

test('the first write retains only the newest bytes of an oversized old log', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'joy-runtime-log-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'core.log');
  writeFileSync(path, 'old start and tail');
  const sink = new RotatingLog(path, 4);
  const finished = once(sink, 'finish');
  sink.end('new');
  await finished;
  assert.equal(readFileSync(path, 'utf8'), 'new');
  assert.equal(readFileSync(`${path}.1`, 'utf8'), 'tail');
});
