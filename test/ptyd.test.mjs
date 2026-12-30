import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect, createServer } from 'node:net';
import { once } from 'node:events';
import xterm from '@xterm/xterm';
import pty from 'node-pty';
import { shellCwd } from '../ptyd/cwd.ts';
import { Scrollback } from '../ptyd/scrollback.ts';
import { PtyClient } from '../core/ptyclient.ts';

test('an acknowledgement sent while the daemon link is down is dropped without an error', function down(t) {
  const errors = [];
  const link = new PtyClient((m) => errors.push(m), join(tmpdir(), 'joy-no-daemon.sock'));
  t.after(() => link.close());
  link.send({ op: 'ack', id: 'x', offset: 1 });
  assert.deepEqual(errors, []);
});

test('a paste larger than one request arrives whole, in pieces the daemon accepts', async function paste(t) {
  const path = join(mkdtempSync(join(tmpdir(), 'joy-paste-')), 'ptyd.sock');
  const lines = [];
  const daemon = createServer((socket) => {
    let rest = '';
    socket.setEncoding('utf8').on('data', (data) => {
      const parts = (rest + data).split('\n');
      rest = parts.pop();
      lines.push(...parts);
      daemon.emit('lines');
    });
  }).listen(path);
  await once(daemon, 'listening');
  const errors = [];
  const link = new PtyClient((m) => errors.push(m), path);
  t.after(() => { link.close(); daemon.close(); });
  await once(daemon, 'lines');
  // The odd length puts a two-unit character on every even boundary.
  const text = `\x1b[200~${'😀\n'.repeat(300_000)}\x1b[201~`;
  link.send({ op: 'write', id: 'x', data: text });
  link.send({ op: 'write', id: 'x', data: 'end' });
  while (!lines.at(-1).includes('"end"') && !errors.length) await once(daemon, 'lines');
  assert.deepEqual(errors, []);
  const written = lines.map((line) => JSON.parse(line)).filter(({ op }) => op === 'write');
  assert.ok(lines.every(({ length }) => length <= 512 * 1024));
  assert.ok(written.every(({ id, data }) => id === 'x' && data.isWellFormed()));
  assert.ok(written.map(({ data }) => data).join('') === `${text}end`);
  link.send({ op: 'write', id: 'x', data: 'x'.repeat(5 * 1024 * 1024) });
  assert.deepEqual(errors.map(({ message }) => message), ['The terminal request is too large or the terminal is busy.']);
});

test('scrollback keeps the newest bytes and replays from an offset', function sb() {
  const b = new Scrollback(10);
  b.push('abcdef'); const end = b.push('ghijkl');
  assert.equal(end, 12);
  assert.equal(b.from(0).text, 'cdefghijkl');
  assert.equal(b.from(9).text, 'jkl');
});

test('a trimmed replay restores the terminal modes that were trimmed away', function modes() {
  const b = new Scrollback(8);
  b.push('\x1b[?1049h\x1b[?1002;1006h\x1b[?25l'); b.push('\x1b[?2004h\x1b[?2004l'); b.push('newest!!');
  assert.equal(b.from(0).text, '\x1b[?1049h\x1b[?1002h\x1b[?1006h\x1b[?25l\x1b[?2004lnewest!!');
});

test('a mode sequence split by the trim is still remembered, and a terminal reset forgets all', function split() {
  const b = new Scrollback(4);
  b.push('\x1b[?10'); b.push('49h'); b.push('abcd');
  assert.equal(b.from(0).text, '\x1b[?1049habcd');
  b.push('\x1bcwxyz');
  assert.equal(b.from(0).text, 'wxyz');
});

test('scrollback restores a split CSI prefix and keeps raw stream offsets', () => {
  const buffer = new Scrollback(9);
  const output = '\x1b[?2004h\x1b[38;5;52mtext';
  const offset = buffer.push(output);

  assert.deepEqual(buffer.from(0), { offset, text: output });
  assert.deepEqual(buffer.from(offset - 4), { offset, text: 'text' });

  const next = buffer.push('more');
  assert.deepEqual(buffer.from(0), { offset: next, text: `${output}more` });
  buffer.push('12345');
  assert.equal(buffer.from(0).text, '\x1b[?2004hmore12345');
});

test('scrollback consumes trimmed OSC and DCS payloads with bounded replay prefixes', async () => {
  for (const [introducer, terminator] of [['\x1b]2;', '\x07'], ['\x1bPq', '\x1b\\']]) {
    const buffer = new Scrollback(16);
    const offset = buffer.push(introducer + 'x'.repeat(100_000));
    const replay = buffer.from(0);

    assert.equal(replay.offset, offset);
    assert.ok(replay.text.length <= 32);
    const term = new xterm.Terminal();
    const paint = (data) => new Promise((resolve) => term.write(data, resolve));
    try {
      await paint(replay.text);
      await paint(`payload${terminator}screen`);
      assert.equal(term.buffer.active.getLine(0)?.translateToString(true), 'screen');
    } finally {
      term.dispose();
    }
  }
});

function client(sock) {
  const s = connect(sock); s.setEncoding('utf8');
  const msgs = []; let buf = '';
  s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { msgs.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  return { s, msgs, send: (m) => s.write(JSON.stringify(m) + '\n'), ready: new Promise((r) => s.on('connect', r)) };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function daemon(t, extraEnv = {}) {
  const home = mkdtempSync(join(tmpdir(), 'jp-'));
  const sock = join(home, 'ptyd.sock');
  const d = spawn(process.execPath, ['ptyd/daemon.ts'], {
    env: { ...process.env, JOY_HOME: home, ...extraEnv }, stdio: 'ignore',
  });
  t.after(() => d.kill());
  return sock;
}

test('a terminal outlives its client and replays output produced while detached', async function survive(t) {
  const sock = daemon(t);
  await wait(800);
  const a = client(sock); await a.ready;
  t.after(() => a.s.destroy());
  a.send({ op: 'open', id: 'x', cmd: 'sleep 1; echo joy-$((6*7)); sleep 30' });
  await wait(200); a.s.destroy();
  await wait(1800);
  const b = client(sock); await b.ready;
  t.after(() => b.s.destroy());
  b.send({ op: 'list' }); b.send({ op: 'attach', id: 'x', fromOffset: 0 });
  await wait(400);
  const list = b.msgs.find((m) => m.ev === 'list');
  assert.equal(list.terms[0].exit, undefined);
  assert.ok(b.msgs.some((m) => m.ev === 'data' && m.replay && m.chunk.includes('joy-42')));
});

async function nextMessage(terminal, matches) {
  let found;
  while (!(found = terminal.msgs.find(matches))) await once(terminal.s, 'data');
  return found;
}

test('PTYd delivers the terminal list behind a large scrollback replay', async function replayAndList(t) {
  const home = mkdtempSync(join(tmpdir(), 'joy-replay-'));
  const sock = daemon(t, { HOME: home, SHELL: '/bin/sh' });
  await wait(800);
  const writer = client(sock);
  t.after(() => writer.s.destroy());
  await writer.ready;

  const id = 'large-replay';
  writer.send({
    op: 'open', id, cwd: home,
    cmd: "/usr/bin/head -c 2100000 /dev/zero | /usr/bin/tr '\\000' '\\001'",
  });
  const exit = await nextMessage(writer, message => message.ev === 'exit' && message.id === id);
  assert.equal(exit.code, 0);

  const viewer = client(sock);
  t.after(() => viewer.s.destroy());
  await viewer.ready;
  viewer.s.write(`${JSON.stringify({ op: 'attach', id })}\n${JSON.stringify({ op: 'list' })}\n`);
  await Promise.race([
    nextMessage(viewer, message => message.ev === 'list'),
    once(viewer.s, 'close'),
  ]);
  assert.deepEqual(viewer.msgs.map(message => message.ev), ['data', 'list']);
  assert.ok(viewer.msgs[0].chunk.length >= 2 * 1024 * 1024);
  assert.equal(viewer.msgs[1].terms[0].id, id);
});

test('live output reaches only attached viewers and detached output is replayed on reattach', async function subscribers(t) {
  const sock = daemon(t);
  await wait(800);
  const first = client(sock);
  const second = client(sock);
  t.after(() => { first.s.destroy(); second.s.destroy(); });
  await Promise.all([first.ready, second.ready]);

  const id = 'viewed';
  const output = (message, content) => message.ev === 'data' && message.id === id && message.chunk.includes(content);
  first.send({ op: 'open', id, cmd: 'stty -echo; while IFS= read -r line; do printf "OUT:%s\\n" "$line"; done' });
  await nextMessage(first, (message) => message.ev === 'opened' && message.term.id === id);
  first.send({ op: 'attach', id, subscription: 1 });
  await nextMessage(first, (message) => message.replay && message.subscription === 1);

  first.send({ op: 'write', id, data: 'one\r' });
  await nextMessage(first, (message) => output(message, 'OUT:one'));
  second.send({ op: 'list' });
  await nextMessage(second, (message) => message.ev === 'list');
  assert.equal(second.msgs.some((message) => message.ev === 'data'), false);

  second.send({ op: 'attach', id, subscription: 2 });
  await nextMessage(second, (message) => message.replay && message.subscription === 2);
  first.send({ op: 'detach', id });
  first.send({ op: 'write', id, data: 'two\r' });
  await nextMessage(second, (message) => output(message, 'OUT:two'));
  first.send({ op: 'list' });
  await nextMessage(first, (message) => message.ev === 'list');
  assert.equal(first.msgs.some((message) => output(message, 'OUT:two')), false);

  first.send({ op: 'attach', id, subscription: 3 });
  const replay = await nextMessage(first, (message) => message.replay && message.subscription === 3);
  assert.match(replay.chunk, /OUT:one/);
  assert.match(replay.chunk, /OUT:two/);
});

test('repeating an open request returns the running terminal', async function reopen(t) {
  const sock = daemon(t);
  await wait(800);
  const terminal = client(sock);
  await terminal.ready;
  t.after(() => terminal.s.destroy());
  const open = { op: 'open', id: 'pane', cmd: 'sleep 30' };

  terminal.send(open);
  terminal.send(open);
  terminal.send({ op: 'list' });
  const list = await nextMessage(terminal, message => message.ev === 'list');

  assert.deepEqual(terminal.msgs.map(({ ev, op }) => op ?? ev), ['opened', 'open', 'open', 'list']);
  assert.deepEqual(list.terms.map(({ id }) => id), ['pane']);
});

test('PTYs report the shell directory after cd without attaching a viewer', async function currentDirectory(t) {
  const home = mkdtempSync(join(tmpdir(), 'joy cwd '));
  const sock = daemon(t, { HOME: home, SHELL: '/bin/sh' });
  await wait(800);
  const terminal = client(sock);
  await terminal.ready;
  t.after(() => terminal.s.destroy());

  const id = 'current-directory';
  terminal.send({ op: 'open', id, cwd: home });
  await nextMessage(terminal, message => message.ev === 'opened' && message.term.id === id);
  terminal.send({ op: 'write', id, data: 'cd /System\r' });
  const changed = await nextMessage(terminal, message => message.ev === 'cwd' && message.term.cwd === '/System');
  assert.equal(changed.term.id, id);
  terminal.send({ op: 'list' });
  const list = await nextMessage(terminal, message => message.ev === 'list');
  assert.equal(list.terms.find(term => term.id === id).cwd, '/System');
  assert.equal(terminal.msgs.some(message => message.ev === 'data'), false);
});

test('a terminal that is still starting does not report the folder Joy runs in', async function starting(t) {
  const shell = pty.spawn('/bin/sh', [], { cwd: '/System' });
  t.after(() => shell.kill('SIGKILL'));
  process.kill(shell.pid, 'SIGSTOP');
  assert.equal(await shellCwd(shell.pid), undefined);
  process.kill(shell.pid, 'SIGCONT');
  await wait(500);
  assert.equal(await shellCwd(shell.pid), '/System');
});

test('terminals do not take over the preview link of the connection Joy was started from', async function ownLink(t) {
  const sock = daemon(t, { SHELL: '/bin/sh', LC_JOY: 'd'.repeat(32) });
  await wait(800);
  const terminal = client(sock);
  await terminal.ready;
  t.after(() => terminal.s.destroy());

  terminal.send({ op: 'open', id: 'link', cwd: '/' });
  await nextMessage(terminal, message => message.ev === 'opened' && message.term.id === 'link');
  terminal.send({ op: 'attach', id: 'link' });
  terminal.send({ op: 'write', id: 'link', data: 'echo "link=[$LC_JOY]"\r' });
  await nextMessage(terminal, message => message.ev === 'data' && /link=\[d*\]/.test(message.chunk));
  assert.match(text(terminal, 'link'), /link=\[\]/);
});

const output = (terminal, id) => terminal.msgs.filter((m) => m.ev === 'data' && m.id === id && !m.replay);
const text = (terminal, id) => output(terminal, id).map((m) => m.chunk).join('');

async function until(terminal, done) {
  while (!done()) {
    assert.equal(terminal.s.destroyed, false, 'the daemon disconnected the viewer');
    const next = new AbortController();
    await Promise.race([once(terminal.s, 'data', next), once(terminal.s, 'close', next)]);
    next.abort();
  }
}

function ackEverything(viewer) {
  let seen = 0;
  const ack = () => {
    for (; seen < viewer.msgs.length; seen += 1) {
      const m = viewer.msgs[seen];
      if (m.ev === 'data' && !m.replay) viewer.send({ op: 'ack', id: m.id, offset: m.offset });
    }
  };
  viewer.s.on('data', ack);
  ack();
}

async function eventually(done, message) {
  for (let tries = 0; tries < 100 && !done(); tries += 1) await wait(50);
  assert.ok(done(), message);
}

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
