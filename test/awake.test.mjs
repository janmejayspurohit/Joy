import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles: [bundle] } = await build({
  stdin: { contents: "export * from './workAwake.ts'; export * from './stayup.ts';", resolveDir: fileURLToPath(new URL('../shell', import.meta.url)) },
  bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false,
});
const MINUTE = 60_000;

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const held = new Map();
  let started = 0;
  const powerSaveBlocker = { start: (kind) => { held.set(started += 1, kind); return started; }, stop: (id) => held.delete(id) };
  const power = Object.assign(new EventEmitter(), { battery: false, isOnBatteryPower: () => power.battery });
  const module = { exports: {} };
  runInNewContext(bundle.text, { module, exports: module.exports, Date, setTimeout, clearTimeout, require: () => ({ powerMonitor: power, powerSaveBlocker }) });
  return { ...module.exports, power, holds: () => [...held.values()], pass: (minutes) => t.mock.timers.tick(minutes * MINUTE) };
}

test('the Mac stays awake while a terminal prints, and is let go half an hour after the last output', (t) => {
  const s = setup(t);
  const work = new s.WorkAwake();
  assert.deepEqual(s.holds(), []);
  work.printed();
  s.pass(29);
  work.printed();
  s.pass(29);
  assert.deepEqual(s.holds(), ['prevent-app-suspension']);
  s.pass(1);
  assert.deepEqual(s.holds(), []);
  work.printed();
  assert.deepEqual(s.holds(), ['prevent-app-suspension']);
});

test('on battery it is let go after ten minutes, counted from the last output when the plug is pulled', (t) => {
  const s = setup(t);
  const work = new s.WorkAwake();
  work.printed();
  s.pass(8);
  s.power.battery = true;
  s.power.emit('on-battery');
  s.pass(1);
  assert.equal(s.holds().length, 1);
  s.pass(1);
  assert.deepEqual(s.holds(), []);
  s.power.emit('on-ac');
  assert.deepEqual(s.holds(), []);
});

test('the coffee cup keeps the screen on for the chosen time, or until it is switched off', (t) => {
  const s = setup(t);
  const shown = [];
  const cup = new s.Stayup((duration) => shown.push(duration));
  cup.set(1);
  s.pass(59);
  cup.set(2);
  s.pass(119);
  assert.deepEqual(s.holds(), ['prevent-display-sleep']);
  s.pass(1);
  assert.deepEqual(s.holds(), []);
  cup.set('indefinite');
  s.pass(60 * 24 * 7);
  assert.deepEqual(s.holds(), ['prevent-display-sleep']);
  cup.set(null);
  assert.deepEqual(s.holds(), []);
  assert.deepEqual(shown, [1, 2, null, 'indefinite', null]);
});
