import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ackEverything, client, daemon, eventually, text, until, wait } from './daemon.mjs';

test('a command pauses while its paced viewer is behind, and Ctrl+C still reaches it', async function interrupt(t) {
  const sock = daemon(t);
  await wait(800);
  const viewer = client(sock);
  t.after(() => viewer.s.destroy());
  await viewer.ready;

  const marker = join(mkdtempSync(join(tmpdir(), 'jp-int-')), 'interrupted');
  viewer.send({ op: 'open', id: 'yes', cmd: `trap 'touch ${marker}; exit' INT; yes` });
  viewer.send({ op: 'attach', id: 'yes', flow: true });
  await wait(500);
  const sent = text(viewer, 'yes').length;
  await wait(300);
  assert.equal(text(viewer, 'yes').length, sent, 'output kept coming while the viewer was behind');
  assert.ok(sent < 256 * 1024, `sent ${sent} before pausing`);

  viewer.send({ op: 'write', id: 'yes', data: '\x03' });
  await eventually(() => existsSync(marker), 'Ctrl+C did not reach the paused command');
  ackEverything(viewer);
  await until(viewer, () => viewer.msgs.some((m) => m.ev === 'exit' && m.id === 'yes'));
});

test('closing a paused terminal lets its program exit', async function closePaused(t) {
  const sock = daemon(t);
  await wait(800);
  const viewer = client(sock);
  t.after(() => viewer.s.destroy());
  await viewer.ready;

  const pidFile = join(mkdtempSync(join(tmpdir(), 'jp-close-')), 'pid');
  viewer.send({ op: 'open', id: 'yes', cmd: `echo $$ > ${pidFile}; exec yes` });
  viewer.send({ op: 'attach', id: 'yes', flow: true });
  await wait(500);
  const pid = Number(readFileSync(pidFile, 'utf8'));
  viewer.send({ op: 'close', id: 'yes' });
  await eventually(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'the program is still stuck');
});

test('attaching again resumes a paused command', async function reattach(t) {
  const sock = daemon(t);
  await wait(800);
  const viewer = client(sock);
  t.after(() => viewer.s.destroy());
  await viewer.ready;

  viewer.send({ op: 'open', id: 'yes', cmd: 'yes' });
  viewer.send({ op: 'attach', id: 'yes', flow: true });
  await wait(500);
  const sent = text(viewer, 'yes').length;
  viewer.send({ op: 'attach', id: 'yes', flow: true });
  await eventually(() => text(viewer, 'yes').length > sent, 'the command stayed paused');
});

test('a paused command resumes when its viewer detaches or goes away', async function release(t) {
  const sock = daemon(t);
  await wait(800);
  const observer = client(sock);
  const viewer = client(sock);
  t.after(() => { observer.s.destroy(); viewer.s.destroy(); });
  await Promise.all([observer.ready, viewer.ready]);
  const finished = (id) => observer.msgs.some((m) => m.ev === 'exit' && m.id === id);

  for (const id of ['detached', 'dropped']) {
    viewer.send({ op: 'open', id, cmd: 'read go; seq 1 100000' });
    viewer.send({ op: 'attach', id, flow: true });
    viewer.send({ op: 'write', id, data: '\r' });
  }
  await wait(1000);
  assert.deepEqual([finished('detached'), finished('dropped')], [false, false], 'the commands did not wait for the viewer');

  viewer.send({ op: 'detach', id: 'detached' });
  await until(observer, () => finished('detached'));
  assert.equal(finished('dropped'), false);
  viewer.s.destroy();
  await until(observer, () => finished('dropped'));
});
