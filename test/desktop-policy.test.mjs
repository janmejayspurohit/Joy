import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { APP_ORIGIN, devUiOrigin, externalLink, isJoyPage, isJoySender } from '../shell/desktopPolicy.ts';

const origin = 'http://127.0.0.1:4778';

test('the window admits only its own page on the configured loopback origin', () => {
  assert.equal(devUiOrigin(`${origin}/`), origin);
  assert.throws(() => devUiOrigin('https://example.test'));
  assert.throws(() => devUiOrigin(`${origin}/another-page`));
  assert.equal(isJoyPage(`${origin}/index.html#pane`, origin), true);
  assert.equal(isJoyPage(`${origin}/assets/icon.svg`, origin), false);
  assert.equal(isJoyPage('http://127.0.0.1:4000/', origin), false);
  assert.equal(isJoyPage('joy://app/', APP_ORIGIN), true);
  assert.equal(isJoyPage('joy://app/assets/icon.svg', APP_ORIGIN), false);
  assert.equal(isJoyPage('joy://other/', APP_ORIGIN), false);
});

test('IPC verifies live sender identity, frame identity and frame origin', () => {
  const frame = { url: `${origin}/`, origin, detached: false };
  const contents = { mainFrame: frame, isDestroyed: () => false };
  const event = { sender: contents, senderFrame: frame };
  assert.equal(isJoySender(event, contents, origin), true);
  assert.equal(isJoySender(event, { ...contents }, origin), false);
  assert.equal(isJoySender({ ...event, senderFrame: { ...frame } }, contents, origin), false);
  assert.equal(isJoySender({ ...event, senderFrame: null }, contents, origin), false);
  frame.origin = 'null';
  assert.equal(isJoySender(event, contents, origin), false);
  frame.origin = origin;
  frame.detached = true;
  assert.equal(isJoySender(event, contents, origin), false);
});

test('only web links may reach the external browser', () => {
  assert.equal(externalLink('https://example.test/issue/5'), 'https://example.test/issue/5');
  assert.equal(externalLink('http://example.test/'), 'http://example.test/');
  assert.equal(externalLink('file:///tmp/file'), undefined);
  assert.equal(externalLink('custom-app://open'), undefined);
  assert.equal(externalLink('data:text/plain,hello'), undefined);
});

test('the bundled sandbox preload exposes its bridges only to the trusted page', async () => {
  const { outputFiles: [bundle] } = await build({
    entryPoints: [fileURLToPath(new URL('../shell/preload.ts', import.meta.url))],
    bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false,
  });
  function bridges(url, isMainFrame = true) {
    const exposed = {};
    runInNewContext(bundle.text, {
      process: { isMainFrame, argv: [`--joy-ui-origin=${origin}`, '--joy-port=4777', '--joy-token=fixture'] },
      location: { href: url },
      document: { addEventListener() {} },
      URL,
      require(name) {
        assert.equal(name, 'electron');
        return { contextBridge: { exposeInMainWorld(key, value) { exposed[key] = value; } } };
      },
    });
    return exposed;
  }

  const page = bridges(`${origin}/`);
  assert.deepEqual(Object.keys(page), ['joy', 'joyAwake', 'joyEar', 'joyUpdates']);
  assert.equal(page.joy.port, 4777);
  for (const name of ['onTerminalClose', 'setIcon', 'quit', 'findFiles', 'openFile', 'isOnStudio', 'sendToStudio', 'conditions', 'terminalMetrics']) assert.equal(typeof page.joy[name], 'function', name);
  assert.equal(typeof page.joyEar.start, 'function');
  assert.equal(typeof page.joyAwake.set, 'function');
  assert.deepEqual(bridges(`${origin}/`, false), {});
  assert.deepEqual(bridges('https://example.test/'), {});
});
