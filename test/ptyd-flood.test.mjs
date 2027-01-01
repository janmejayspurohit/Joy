import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ackEverything, client, daemon, eventually, output, text, until, wait } from './daemon.mjs';

test('a flooding pane waits for a slow paced viewer instead of disconnecting it, and its neighbour keeps working', async function twoPanes(t) {
  const sock = daemon(t);
  await wait(800);
  const viewer = client(sock);
  t.after(() => viewer.s.destroy());
  await viewer.ready;

  viewer.send({ op: 'open', id: 'echo', cmd: 'stty -echo; while IFS= read -r line; do printf "OUT:%s\\n" "$line"; done' });
  viewer.send({ op: 'open', id: 'flood', cmd: 'read go; seq 1 200000; echo flood-done; sleep 30' });
  viewer.send({ op: 'attach', id: 'echo', flow: true, subscription: 1 });
  viewer.send({ op: 'attach', id: 'flood', flow: true, subscription: 2 });
  await until(viewer, () => viewer.msgs.some((m) => m.replay && m.subscription === 2));
  let offset = viewer.msgs.find((m) => m.replay && m.subscription === 2).offset;
  ackEverything(viewer);

  viewer.s.pause();
  viewer.send({ op: 'write', id: 'flood', data: '\r' });
  await wait(1000);
  viewer.s.resume();
  viewer.send({ op: 'write', id: 'echo', data: 'still-here\r' });
  await until(viewer, () => text(viewer, 'echo').includes('OUT:still-here'));
  await until(viewer, () => text(viewer, 'flood').includes('flood-done'));

  for (const m of output(viewer, 'flood')) {
    assert.equal(m.offset - m.chunk.length, offset, 'a piece of output went missing');
    offset = m.offset;
  }
  assert.match(text(viewer, 'flood'), /\n199999\r\n200000\r\nflood-done/);
});

test('many flooding panes behind a viewer that stops reading stay connected and all resume', async function manyPanes(t) {
  const sock = daemon(t);
  await wait(800);
  const viewer = client(sock);
  t.after(() => viewer.s.destroy());
  await viewer.ready;

  const ids = Array.from({ length: 8 }, (_, i) => `yes${i}`);
  ids.forEach((id) => {
    viewer.send({ op: 'open', id, cmd: 'read go; yes' });
    viewer.send({ op: 'attach', id, flow: true });
  });
  await until(viewer, () => viewer.msgs.filter((m) => m.replay).length === ids.length);
  viewer.s.pause();
  ids.forEach((id) => viewer.send({ op: 'write', id, data: '\r' }));
  await wait(1000);
  viewer.s.resume();
  await wait(500);
  assert.equal(viewer.s.destroyed, false, 'the daemon disconnected the viewer');

  const last = (id) => viewer.msgs.findLast((m) => m.ev === 'data' && m.id === id).offset;
  const before = ids.map(last);
  ackEverything(viewer);
  await eventually(() => ids.every((id, i) => last(id) > before[i]), 'a pane stayed paused');
});
