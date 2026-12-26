import { test } from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../web/src/client.ts';

test('mounted terminals reattach once and replay missed output before live output', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sockets = [];
  class FakeSocket {
    static OPEN = 1;
    readyState = FakeSocket.OPEN;
    sent = [];

    constructor() { sockets.push(this); }
    send(text) { this.sent.push(JSON.parse(text)); }
    receive(message) { this.onmessage({ data: JSON.stringify(message) }); }
  }
  const webSocket = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: FakeSocket });
  globalThis.window = { joy: { port: 1234, token: 'test' } };
  t.after(() => {
    Object.defineProperty(globalThis, 'WebSocket', webSocket);
    delete globalThis.window;
  });

  const id = 'term';
  const seen = [];
  const hello = { t: 'hello' };
  const list = { t: 'pty', ev: 'list', terms: [{ id, title: 'zsh', cwd: '/tmp' }] };
  const data = (chunk, offset, replay = false, subscription) => ({ t: 'pty', ev: 'data', id, chunk, offset, replay, subscription });
  const attaches = (socket) => socket.sent.filter(({ op }) => op === 'attach');
  const attach = (subscription) => ({ t: 'pty', op: 'attach', id, fromOffset: 0, subscription, flow: true });
  core.connect();
  const first = sockets[0];
  first.receive(hello);
  first.receive(list);

  const detach = core.attachPty(id, (chunk, replay) => { seen.push({ chunk, replay }); });
  t.after(detach);
  assert.deepEqual(attaches(first), [attach(1)]);
  first.receive(data('first', 5, true));
  first.onclose();
  core.resizePty(id, 96, 42);
  assert.equal(core.acceptsPtyInput(id), false);
  assert.equal(first.sent.some(({ op }) => op === 'resize'), false);
  t.mock.timers.tick(800);

  const second = sockets[1];
  second.receive(hello);
  second.receive(data('lost', 9));
  second.receive(list);
  second.receive(list);
  assert.deepEqual(attaches(second), [attach(2)]);
  second.receive(data('lost', 9));
  second.receive(data('first', 5, true, 1));
  second.receive(data('firstlost', 9, true, 2));
  assert.equal(core.acceptsPtyInput(id), true);
  assert.deepEqual(second.sent.at(-1), { t: 'pty', op: 'resize', id, cols: 96, rows: 42 });
  second.receive(data('firstlost', 9, true));
  second.receive(data('next', 13));
  second.receive(data('next', 13));
  second.receive(data('xtmore', 17));
  assert.deepEqual(seen, [
    { chunk: 'first', replay: true },
    { chunk: 'lost', replay: false },
    { chunk: 'next', replay: false },
    { chunk: 'more', replay: false },
  ]);

  second.onclose();
  t.mock.timers.tick(800);
  const third = sockets[2];
  third.receive(hello);
  third.receive(list);
  assert.deepEqual(attaches(third), [attach(3)]);
  third.receive(data('firstlostnextmore', 17, true));
  assert.equal(seen.length, 4);

  third.receive({ t: 'pty', ev: 'resync' });
  third.receive(data('stale', 22));
  third.receive(list);
  assert.deepEqual(attaches(third), [attach(3), attach(4)]);
  third.receive(data('firstlostnextmore', 17, true, 3));
  third.receive(data('firstlostnextmoreagain', 22, true, 4));
  assert.deepEqual(seen.at(-1), { chunk: 'again', replay: false });

  third.receive({ t: 'pty', ev: 'resync' });
  third.receive(list);
  third.receive(data('retained tail', 3_000_000, true, 5));
  assert.deepEqual(seen.at(-1), { chunk: 'retained tail', replay: true });

  detach();
  assert.deepEqual(third.sent.at(-1), { t: 'pty', op: 'detach', id });
  third.onclose();
  t.mock.timers.tick(800);
  const fourth = sockets[3];
  fourth.receive(hello);
  fourth.receive(list);
  assert.deepEqual(attaches(fourth), []);

  fourth.receive({ t: 'pty', ev: 'error', message: 'The terminal daemon is reconnecting.' });
  assert.equal(core.snap.ptyListReady, false);
  assert.equal(core.snap.lastError, undefined);

  const other = 'other';
  const finishFirst = core.attachPty(id, () => {});
  const finishOther = core.attachPty(other, () => {});
  t.after(finishFirst);
  t.after(finishOther);
  assert.deepEqual(attaches(fourth), []);
  fourth.receive({ ...list, terms: [...list.terms, { ...list.terms[0], id: other }] });
  assert.deepEqual(attaches(fourth), [attach(6)]);
  fourth.receive(data('recovered', 9, true, 6));
  assert.deepEqual(attaches(fourth), [attach(6), { ...attach(7), id: other }]);
  fourth.receive({ ...data('second pane', 11, true, 7), id: other });
  assert.equal(core.acceptsPtyInput(other), true);
});
