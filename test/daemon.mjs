import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function client(sock) {
  const s = connect(sock); s.setEncoding('utf8');
  const msgs = []; let buf = '';
  s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { msgs.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  return { s, msgs, send: (m) => s.write(JSON.stringify(m) + '\n'), ready: new Promise((r) => s.on('connect', r)) };
}
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function daemon(t, extraEnv = {}) {
  const home = mkdtempSync(join(tmpdir(), 'jp-'));
  const sock = join(home, 'ptyd.sock');
  const d = spawn(process.execPath, ['ptyd/daemon.ts'], {
    env: { ...process.env, JOY_HOME: home, ...extraEnv }, stdio: 'ignore',
  });
  t.after(() => d.kill());
  return sock;
}

export async function nextMessage(terminal, matches) {
  let found;
  while (!(found = terminal.msgs.find(matches))) await once(terminal.s, 'data');
  return found;
}

export const output = (terminal, id) => terminal.msgs.filter((m) => m.ev === 'data' && m.id === id && !m.replay);
export const text = (terminal, id) => output(terminal, id).map((m) => m.chunk).join('');

export async function until(terminal, done) {
  while (!done()) {
    assert.equal(terminal.s.destroyed, false, 'the daemon disconnected the viewer');
    const next = new AbortController();
    await Promise.race([once(terminal.s, 'data', next), once(terminal.s, 'close', next)]);
    next.abort();
  }
}

export function ackEverything(viewer) {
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

export async function eventually(done, message) {
  for (let tries = 0; tries < 100 && !done(); tries += 1) await wait(50);
  assert.ok(done(), message);
}
