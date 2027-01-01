import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { APP_DIR } from '../scripts/build.mjs';
import { PressureWatch } from '../shell/macStats.ts';
import { calm, tone } from '../web/src/stats/menuBar.ts';
import { isHigh, speed, words } from '../web/src/stats/stats.ts';

const CALM = { cpu: 8, ram: 62, gpu: 3, up: 0, down: 0, pressure: 1, heat: 0 };

test('a speed is always two digits wide', () => {
  assert.deepEqual([0, 2400, 9960, 34_000, 99_400, 99_600, 300_000, 9_960_000, 34_000_000].map((bytes) => speed(bytes).join(' ')),
    ['0.0 kB/s', '2.4 kB/s', '10 kB/s', '34 kB/s', '99 kB/s', '0.1 MB/s', '0.3 MB/s', '10 MB/s', '34 MB/s']);
});

test('the network number ignores small changes, and an arrow goes out only at half the speed that lit it', () => {
  const busy = calm({ lit: 0, shown: 0 }, 1_200_000);
  assert.deepEqual(busy, { lit: 3, shown: 1_200_000 });
  assert.deepEqual(calm(busy, 1_150_000), busy);
  assert.deepEqual(calm(busy, 900_000), { lit: 3, shown: 900_000 });
  assert.deepEqual(calm(busy, 400_000), { lit: 2, shown: 400_000 });
});

test('the bars are green, light green, yellow, orange, and red where the tiles turn red', () => {
  assert.deepEqual([0, 50, 51, 65, 66, 75, 76, 85, 86, 100].map(tone),
    ['#2ed176', '#2ed176', '#a8e84f', '#a8e84f', '#ffcd32', '#ffcd32', '#ff8a1f', '#ff8a1f', '#ff4242', '#ff4242']);
});

test('the card comes once for full memory, and again only after a calm minute', () => {
  const watch = new PressureWatch();
  const at = (seconds, change = {}) => watch.judge({ ...CALM, ...change }, seconds * 1000);
  assert.deepEqual(at(0), { level: 0, alert: false });
  assert.equal(at(5, { pressure: 2 }).level, 1);
  assert.deepEqual(at(10, { pressure: 4 }), { level: 2, cause: 'memory', alert: true });
  assert.equal(at(15, { pressure: 4 }).alert, false);
  at(20);
  assert.equal(at(40, { pressure: 4 }).alert, false);
  at(45, { ram: 92, gpu: 99 });
  at(105, { ram: 92 });
  assert.equal(at(110, { pressure: 4 }).alert, true);
});

test('a flat out processor counts after a minute, and one pause starts the minute again', () => {
  const watch = new PressureWatch();
  const level = (seconds, cpu) => watch.judge({ ...CALM, cpu }, seconds * 1000).level;
  assert.deepEqual([level(0, 99), level(20, 99), level(55, 99), level(60, 99)], [1, 1, 1, 2]);
  assert.deepEqual([level(65, 40), level(70, 99), level(125, 99), level(130, 99)], [0, 1, 1, 2]);
});

test('a red tile never stands under a word that says all is fine', () => {
  assert.deepEqual([85, 85.4, 85.5, 100].map(isHigh), [false, false, true, true]);
  const say = (change) => words(new PressureWatch().judge({ ...CALM, ...change }, 0)).join(': ');
  assert.deepEqual([{}, { ram: 86 }, { cpu: 86 }, { gpu: 86 }, { heat: 2 }, { gpu: 99, pressure: 4 }].map(say),
    ['Chilling: Give me more.', 'Engines lit: Memory is climbing fast', 'Engines lit: The CPU is at full burn', 'Engines lit: The GPU is painting like crazy', 'Engines lit: The Mac feels the sun', 'Perfect storm!: Memory is flooding']);
});

test('the helper reads this Mac, names the biggest app, and ends with Joy', async () => {
  const helper = spawn(join(APP_DIR, 'bin', 'joy-stats'), { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: helper.stdout })[Symbol.asyncIterator]();
  const next = async () => JSON.parse((await lines.next()).value);
  const reading = await next();
  for (const key of ['cpu', 'ram', 'gpu']) assert.ok(reading[key] >= 0 && reading[key] <= 100, `${key} ${reading[key]}`);
  assert.ok(reading.ram > 1 && reading.up >= 0 && reading.down >= 0 && [1, 2, 4].includes(reading.pressure));
  helper.stdin.write('memory\n');
  const biggest = await next();
  assert.ok(biggest.most && biggest.bytes > 1e7, JSON.stringify(biggest));
  helper.stdin.end();
  assert.deepEqual(await once(helper, 'close'), [0, null]);
});
