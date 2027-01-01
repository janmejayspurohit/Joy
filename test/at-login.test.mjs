import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const { outputFiles: [bundle] } = await build({
  entryPoints: [fileURLToPath(new URL('../shell/atLogin.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false,
});

function setup(status, afterSet = status) {
  const asked = [];
  const app = {
    getLoginItemSettings: () => ({ status }),
    setLoginItemSettings: ({ openAtLogin }) => { asked.push(openAtLogin); status = afterSet; },
  };
  const module = { exports: {} };
  runInNewContext(bundle.text, { module, exports: module.exports, require: () => ({ app }) });
  return { asked, ...module.exports };
}

test('the switch shows what macOS says, and only looking changes nothing', () => {
  for (const [status, shown] of [['enabled', 'on'], ['requires-approval', 'blocked'], ['not-registered', 'off'], ['not-found', 'off']]) {
    const s = setup(status);
    assert.equal(s.atLogin(), shown);
    assert.deepEqual(s.asked, []);
  }
});

test('after a click the switch shows what macOS made of it, not what was asked', () => {
  for (const [before, on, after, shown] of [['not-registered', true, 'enabled', 'on'], ['not-registered', true, 'requires-approval', 'blocked'], ['not-registered', true, 'not-registered', 'off'], ['enabled', false, 'not-registered', 'off']]) {
    const s = setup(before, after);
    assert.equal(s.setAtLogin(on), shown);
    assert.deepEqual(s.asked, [on]);
  }
});
