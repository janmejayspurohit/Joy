import { test } from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../web/src/client.ts';

const sockets = [];
class FakeSocket {
  static OPEN = 1;
  readyState = FakeSocket.OPEN;
  sent = [];

  constructor() { sockets.push(this); }
  send(text) { this.sent.push(JSON.parse(text)); }
  receive(message) { this.onmessage({ data: JSON.stringify(message) }); }
}

const listeners = new Map();
const page = { hidden: false, addEventListener: (name, listener) => listeners.set(name, listener) };
Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: FakeSocket });
globalThis.window = { joy: { port: 1234, token: 'test' } };
globalThis.document = page;

core.connect();
const socket = sockets[0];
socket.receive({ t: 'hello' });
socket.receive({ t: 'pty', ev: 'list', terms: ['acked', 'hidden', 'gap', 'late'].map((id) => ({ id, title: 'zsh', cwd: '/tmp' })) });

const sent = (op) => socket.sent.filter((message) => message.op === op);
const output = (id, chunk, offset, extra) => socket.receive({ t: 'pty', ev: 'data', id, chunk, offset, ...extra });

function mount(t, id) {
  const drawn = [];
  t.after(core.attachPty(id, (chunk, replay, parsed) => drawn.push({ chunk, replay, parsed })));
  output(id, 'start', 5, { replay: true, subscription: sent('attach').at(-1).subscription });
  return drawn;
}

test('the window acknowledges output once xterm has parsed it, in steps', (t) => {
  const drawn = mount(t, 'acked');
  assert.equal(sent('attach').at(-1).flow, true);
  drawn[0].parsed();

  output('acked', 'x'.repeat(100), 105);
  drawn.at(-1).parsed();
  assert.deepEqual(sent('ack'), [], 'a few bytes are not worth a message');

  output('acked', 'y'.repeat(20_000), 20_105);
  assert.deepEqual(sent('ack'), [], 'not before xterm has parsed it');
  drawn.at(-1).parsed();
  assert.deepEqual(sent('ack'), [{ t: 'pty', op: 'ack', id: 'acked', offset: 20_105 }]);
});

test('a hidden window acknowledges on receipt, stops drawing past a backlog, and catches up when shown', (t) => {
  const drawn = mount(t, 'hidden');
  drawn[0].parsed();
  assert.ok(listeners.has('visibilitychange'), 'the client does not watch page visibility');
  page.hidden = true;
  listeners.get('visibilitychange')();

  const chunk = 'z'.repeat(128 * 1024);
  let offset = 5;
  for (let i = 0; i < 12; i += 1) { offset += chunk.length; output('hidden', chunk, offset); }
  assert.equal(sent('ack').at(-1)?.offset, offset, 'the command must not wait for a hidden window');
  const drawnOffset = 5 + (drawn.length - 1) * chunk.length;
  assert.ok(drawnOffset < offset, 'kept drawing into a window nobody sees');

  page.hidden = false;
  listeners.get('visibilitychange')();
  assert.deepEqual(sent('detach').at(-1), { t: 'pty', op: 'detach', id: 'hidden' });
  output('hidden', chunk.repeat(12), offset, { replay: true, subscription: sent('attach').at(-1).subscription });
  assert.equal(drawn.at(-1).replay, false, 'the missed part is appended without a reset');
  assert.equal(drawn.at(-1).chunk.length, offset - drawnOffset);
});

test('output still unparsed when the window hides is acknowledged at once', (t) => {
  mount(t, 'late');
  output('late', 'q'.repeat(20_000), 20_005);
  page.hidden = true;
  listeners.get('visibilitychange')();
  assert.deepEqual(sent('ack').at(-1), { t: 'pty', op: 'ack', id: 'late', offset: 20_005 });
  page.hidden = false;
  listeners.get('visibilitychange')();
});

test('a pane that missed output detaches before it reattaches, so the daemon stops waiting for it', (t) => {
  mount(t, 'gap');
  output('gap', 'abc', 100);
  assert.deepEqual(socket.sent.slice(-2).map((message) => message.op), ['detach', 'attach']);
});
