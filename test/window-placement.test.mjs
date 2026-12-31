import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const { outputFiles: [bundle] } = await build({
  entryPoints: [fileURLToPath(new URL('../shell/windowPlacement.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false,
});
let hides = 0;
const area = { x: 0, y: 0, width: 1920, height: 1080 };
const powerMonitor = new EventEmitter();
const asked = [];
const electron = { app: { hide() { hides += 1; } }, Menu: { sendActionToFirstResponder: (action) => asked.push(action) }, powerMonitor, screen: { getDisplayMatching: () => ({ workArea: area }) } };
const module = { exports: {} };
const load = createRequire(import.meta.url);
runInNewContext(bundle.text, { module, exports: module.exports, setTimeout: (...args) => setTimeout(...args), clearTimeout: (timer) => clearTimeout(timer), require: (name) => (name === 'electron' ? electron : load(name)) });
const { enterFullScreen, leaveFullScreenSpace, restoreWindowPlacement, saveWindowPlacement } = module.exports;

const fakeWindow = (full, hidden = false) => ({
  isDestroyed: () => false, isFullScreen: () => full,
  webContents: { isDestroyed: () => false, mainFrame: { detached: false, executeJavaScript: async (code) => runInNewContext(code, { document: { hidden } }) } },
});

test('a full-screen window hides Joy and waits for the Space switch before it closes', async () => {
  hides = 0;
  const started = performance.now();
  await leaveFullScreenSpace(fakeWindow(true));
  assert.equal(hides, 1);
  assert.ok(performance.now() - started >= 700, 'closing during the switch would jump again');
});

test('a window closes at once when it is not in full screen, or in a Space nobody is looking at', async () => {
  hides = 0;
  const started = performance.now();
  await leaveFullScreenSpace(fakeWindow(false));
  await leaveFullScreenSpace(fakeWindow(true, true));
  assert.equal(hides, 0);
  assert.ok(performance.now() - started < 100);
});

test('a refused full screen is asked for again when Joy comes to the front or the screen is unlocked, until it worked', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const window = Object.assign(new EventEmitter(), { full: false, front: true, tries: 0, isFullScreen: () => window.full, isFocused: () => window.front, setFullScreen() { window.tries += 1; } });
  enterFullScreen(window);
  assert.equal(window.tries, 1);
  for (const come of [() => window.emit('focus'), () => powerMonitor.emit('unlock-screen')]) {
    asked.length = 0;
    come();
    t.mock.timers.tick(1500);
    assert.deepEqual(asked, ['toggleFullScreen:']);
  }
  asked.length = 0;
  window.front = false;
  powerMonitor.emit('unlock-screen');
  t.mock.timers.tick(1500);
  assert.deepEqual(asked, [], 'another app in front would get the request');
  window.front = true;
  window.emit('focus');
  window.full = true;
  window.emit('enter-full-screen');
  window.full = false;
  t.mock.timers.tick(1500);
  window.emit('focus');
  t.mock.timers.tick(1500);
  assert.deepEqual([asked, powerMonitor.listenerCount('unlock-screen')], [[], 0], 'leaving full screen by hand stays left');
});

function storedWindow(saved, { full = false, maximized = false, bounds } = {}) {
  const window = {
    saved, placed: undefined, maximized: false, isDestroyed: () => false, isFullScreen: () => full, isMaximized: () => maximized, isMaximizable: () => true,
    getNormalBounds: () => bounds, getMinimumSize: () => [980, 640], setBounds(next) { window.placed = { ...next }; }, maximize() { window.maximized = true; },
  };
  const localStorage = { getItem: () => window.saved ?? null, setItem: (_key, value) => { window.saved = value; } };
  window.webContents = { isDestroyed: () => false, mainFrame: { detached: false, executeJavaScript: async (code) => runInNewContext(code, { window: { localStorage } }) } };
  return window;
}
const bounds = { x: 40, y: 50, width: 1200, height: 800 };

test('a saved window comes back where it was, maximized only if it was', async () => {
  for (const maximized of [false, true]) {
    const before = storedWindow(undefined, { bounds, maximized });
    await saveWindowPlacement(before);
    const after = storedWindow(before.saved);
    assert.equal(await restoreWindowPlacement(after), false);
    assert.deepEqual([after.placed, after.maximized], [bounds, maximized]);
  }
});

test('a window saved in full screen comes back in full screen and keeps its normal size, also from an earlier version', async () => {
  const now = storedWindow(undefined, { bounds, full: true, maximized: true });
  await saveWindowPlacement(now);
  for (const saved of [now.saved, JSON.stringify({ bounds, mode: 'normal' })]) {
    const after = storedWindow(saved);
    assert.equal(await restoreWindowPlacement(after), true);
    assert.deepEqual([after.placed, after.maximized], [bounds, false]);
  }
});

test('the first start is in full screen', async () => {
  assert.equal(await restoreWindowPlacement(storedWindow(undefined)), true);
});
