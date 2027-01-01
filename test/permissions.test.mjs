import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const { outputFiles: [bundle] } = await build({
  entryPoints: [fileURLToPath(new URL('../shell/permissions.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false,
});

function setup(microphone) {
  const calls = [];
  const electron = {
    shell: { openExternal: async (url) => { calls.push(url); } },
    systemPreferences: { getMediaAccessStatus: () => microphone, askForMediaAccess: async () => { calls.push('ask'); return true; } },
  };
  const module = { exports: {} };
  const load = createRequire(import.meta.url);
  runInNewContext(bundle.text, { module, exports: module.exports, require: (name) => (name === 'electron' ? electron : load(name)) });
  return { calls, ...module.exports };
}

test('the microphone is asked for once, and after a refusal its page in System Settings opens', async () => {
  const pane = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone';
  for (const [status, shown, calls] of [['granted', 'granted', []], ['not-determined', 'not-determined', ['ask']], ['denied', 'denied', [pane]], ['restricted', 'denied', [pane]]]) {
    const s = setup(status);
    assert.equal(s.microphoneAccess(), shown);
    assert.deepEqual(s.calls, []);
    assert.equal(await s.allowMicrophone(), shown);
    assert.deepEqual(s.calls, calls);
  }
});
