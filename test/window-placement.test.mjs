import assert from 'node:assert/strict';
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
const electron = { app: { hide() { hides += 1; } }, screen: { getDisplayMatching: () => ({ workArea: area }) } };
const module = { exports: {} };
const load = createRequire(import.meta.url);
runInNewContext(bundle.text, { module, exports: module.exports, setTimeout, clearTimeout, require: (name) => (name === 'electron' ? electron : load(name)) });
const { leaveFullScreenSpace, restoreWindowPlacement, saveWindowPlacement } = module.exports;

const fakeWindow = (full) => ({ isDestroyed: () => false, isFullScreen: () => full });

test('a full-screen window hides Joy and waits for the Space switch before it closes', async () => {
  hides = 0;
  const started = performance.now();
  await leaveFullScreenSpace(fakeWindow(true));
  assert.equal(hides, 1);
  assert.ok(performance.now() - started >= 700, 'closing during the switch would jump again');
});

test('a window that is not in full screen closes at once', async () => {
  hides = 0;
  const started = performance.now();
  await leaveFullScreenSpace(fakeWindow(false));
  assert.equal(hides, 0);
  assert.ok(performance.now() - started < 100);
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
    await restoreWindowPlacement(after);
    assert.deepEqual([after.placed, after.maximized], [bounds, maximized]);
  }
});

test('a window saved in full screen, by this version or an earlier one, keeps its normal size', async () => {
  const now = storedWindow(undefined, { bounds, full: true, maximized: true });
  await saveWindowPlacement(now);
  for (const saved of [now.saved, JSON.stringify({ bounds, mode: 'fullscreen' })]) {
    const after = storedWindow(saved);
    await restoreWindowPlacement(after);
    assert.deepEqual([after.placed, after.maximized], [bounds, false]);
  }
});
