import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const { outputFiles: [bundle] } = await build({
  entryPoints: [fileURLToPath(new URL('../shell/permissions.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false,
});

function setup(t, { ear, locate, microphone = 'granted', trusted = true }) {
  const bin = mkdtempSync(join(tmpdir(), 'joy-permissions-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const calls = [];
  for (const [name, reply] of [['joy-ear', ear], ['joy-locate', locate]]) {
    const body = reply === undefined ? 'exit 1' : `echo '${JSON.stringify(reply)}'`;
    writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${bin}/calls"\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const electron = {
    shell: { openExternal: async (url) => { calls.push(url); } },
    systemPreferences: {
      getMediaAccessStatus: () => microphone,
      isTrustedAccessibilityClient: (ask) => { if (ask) calls.push('ask accessibility'); return trusted; },
      askForMediaAccess: async () => { calls.push('ask microphone'); return true; },
    },
  };
  const module = { exports: {} };
  const load = createRequire(import.meta.url);
  runInNewContext(bundle.text, { module, exports: module.exports, console: { warn() {} }, require: (name) => (name === 'electron' ? electron : load(name)) });
  const helperCalls = () => readFileSync(join(bin, 'calls'), 'utf8').trim().split('\n').filter((line) => !line.endsWith('--permissions'));
  return { bin, calls, helperCalls, ...module.exports };
}
const pane = (name) => `x-apple.systempreferences:com.apple.preference.security?${name}`;

test('checking combines every source and never asks for anything', async (t) => {
  const s = setup(t, { ear: { automation: 'denied', inputMonitoring: 'not-determined' }, locate: { location: 'granted' }, microphone: 'restricted', trusted: false });
  assert.deepEqual({ ...await s.checkPermissions(s.bin) }, { microphone: 'denied', accessibility: 'denied', automation: 'denied', inputMonitoring: 'not-determined', location: 'granted' });
  assert.deepEqual([s.calls, s.helperCalls()], [[], []]);
});

test('a helper that fails leaves its permissions unknown, not granted', async (t) => {
  const s = setup(t, {});
  assert.deepEqual({ ...await s.checkPermissions(s.bin) }, { microphone: 'granted', accessibility: 'granted', automation: 'unknown', inputMonitoring: 'unknown', location: 'unknown' });
});

test('a permission macOS has not asked about gets the prompt, not System Settings', async (t) => {
  const undecided = 'not-determined';
  const s = setup(t, { ear: { automation: undecided, inputMonitoring: undecided }, locate: { location: undecided }, microphone: undecided });
  for (const name of ['microphone', 'automation', 'inputMonitoring', 'location']) await s.fixPermission(s.bin, name);
  assert.deepEqual(s.calls, ['ask microphone']);
  assert.deepEqual(s.helperCalls().map((line) => line.trim()), ['joy-ear --request automation', 'joy-ear --request inputMonitoring', 'joy-locate']);
});

test('a refused permission opens its own page in System Settings', async (t) => {
  const s = setup(t, { ear: { automation: 'denied', inputMonitoring: 'denied' }, locate: { location: 'denied' }, microphone: 'denied', trusted: false });
  for (const name of ['microphone', 'inputMonitoring', 'automation', 'location', 'accessibility']) await s.fixPermission(s.bin, name);
  assert.deepEqual(s.calls, [pane('Privacy_Microphone'), pane('Privacy_ListenEvent'), pane('Privacy_Automation'), pane('Privacy_LocationServices'), 'ask accessibility', pane('Privacy_Accessibility')]);
});

test('a granted permission needs nothing', async (t) => {
  const s = setup(t, { ear: { automation: 'granted', inputMonitoring: 'granted' }, locate: { location: 'granted' } });
  await s.fixPermission(s.bin, 'accessibility');
  assert.deepEqual(s.calls, []);
});
