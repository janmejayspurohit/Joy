import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { test } from 'node:test';
import WebSocket from 'ws';
import { startCoreServer } from '../core/server.ts';

const quiet = { hello: () => ({}), onClient: () => {} };

test('Core delivers new terminal output behind a large scrollback replay', async function terminalReplay(t) {
  const scrollback = '\x01'.repeat(2 * 1024 * 1024);
  const id = 'reconnect';
  const server = await startCoreServer({
    ...quiet, port: 0, token: 'ui-fixture',
    openPty: reply => ({
      close() {},
      send({ op }) {
        if (op !== 'attach') return;
        reply({ ev: 'data', id, replay: true, chunk: scrollback, offset: scrollback.length });
        reply({ ev: 'data', id, chunk: 'x', offset: scrollback.length + 1 });
      },
    }),
  });
  const client = new WebSocket(`ws://127.0.0.1:${server.port}`);
  t.after(async () => { client.terminate(); await server.close(); });
  const chunks = [];
  const messages = on(client, 'message', { close: ['close'], signal: AbortSignal.timeout(5000) });
  await once(client, 'open');
  client.send(JSON.stringify({ t: 'hello', token: 'ui-fixture' }));
  for await (const [raw] of messages) {
    const message = JSON.parse(raw);
    if (message.t === 'hello') client.send(JSON.stringify({ t: 'pty', op: 'attach', id }));
    if (message.t !== 'pty' || message.ev !== 'data') continue;
    chunks.push(message.chunk);
    if (!message.replay) break;
  }
  assert.deepEqual(chunks.map(chunk => chunk.length), [scrollback.length, 1]);
  assert.equal(client.readyState, WebSocket.OPEN);
});

test('only the packaged window and local development pages may connect', async function origins(t) {
  const server = await startCoreServer({ ...quiet, port: 0, token: 'ui-fixture' });
  t.after(() => server.close());
  const connect = async (origin) => {
    const client = new WebSocket(`ws://127.0.0.1:${server.port}`, { origin });
    const event = await once(client, 'open').then(() => 'open', (error) => error.message);
    client.terminate();
    return event;
  };
  assert.equal(await connect('joy://app'), 'open');
  assert.equal(await connect('http://127.0.0.1:4778'), 'open');
  for (const origin of ['https://example.test', 'joy://other', 'joy://app.example.test', 'file://', 'null']) assert.match(await connect(origin), /403/, origin);
});
