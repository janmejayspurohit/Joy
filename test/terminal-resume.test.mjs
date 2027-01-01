import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const PAGE = 'http://127.0.0.1:4778/';
const SESSION_KEY = 'joy.terminalSession';
const claude = { provider: 'claude', id: randomUUID() };
const codex = { provider: 'codex', id: randomUUID() };

const { outputFiles: [bundle] } = await build({
  entryPoints: [fileURLToPath(new URL('../shell/terminalResume.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false,
});

function loadShell(home) {
  const module = { exports: {} };
  const load = (name) => (name === 'electron' ? { screen: {} } : process.getBuiltinModule(name));
  runInNewContext(bundle.text, { module, exports: module.exports, require: load, process: { env: { JOY_HOME: home } }, Buffer, setTimeout, clearTimeout, setInterval, clearInterval });
  return module.exports;
}

function JoyWindow(terminals) {
  const values = new Map([[SESSION_KEY, JSON.stringify({ terminals, focusedId: terminals[0]?.id })]]);
  const localStorage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const flushed = [];
  const closed = [];
  const mainFrame = {
    detached: false, url: PAGE,
    executeJavaScript: async (code) => runInNewContext(code, { window: { location: { href: PAGE }, localStorage } }),
  };
  const window = {
    isDestroyed: () => false,
    once: (name, listener) => { if (name === 'closed') closed.push(listener); },
    webContents: {
      mainFrame, isDestroyed: () => false, isLoadingMainFrame: () => false, on() {}, off() {},
      session: { flushStorageData: () => flushed.push(values.get(SESSION_KEY)) },
    },
  };
  return { window, flushed, close: () => closed.forEach((listener) => listener()), saved: () => JSON.parse(values.get(SESSION_KEY)).terminals };
}

async function terminalService(t, terminals) {
  const home = mkdtempSync(join(tmpdir(), 'jr-'));
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    socket.on('data', () => socket.write(`${JSON.stringify({ ev: 'resume-snapshot', terminals })}\n`));
  });
  server.listen(join(home, 'ptyd.sock'));
  await once(server, 'listening');
  t.after(() => server.close());
  return home;
}

test('a running session is saved with its terminal and an ended session is forgotten', async (t) => {
  const home = await terminalService(t, [{ id: 'started', resume: claude }, { id: 'ended' }]);
  const joy = JoyWindow([{ id: 'started', cwd: '/work' }, { id: 'ended', cwd: '/work', resume: codex }]);

  await loadShell(home).saveTerminalResume(joy.window);

  assert.deepEqual(joy.saved(), [{ id: 'started', cwd: '/work', resume: claude }, { id: 'ended', cwd: '/work' }]);
});

test('a restarted terminal service does not erase sessions that still need restoring', async (t) => {
  const home = await terminalService(t, []);
  const terminals = [{ id: 'lost', cwd: '/work', resume: claude }];
  const joy = JoyWindow(terminals);

  await loadShell(home).saveTerminalResume(joy.window);

  assert.deepEqual(joy.saved(), terminals);
});

test('an unreachable terminal service leaves the saved sessions alone', async () => {
  const terminals = [{ id: 'kept', cwd: '/work', resume: codex }];
  const joy = JoyWindow(terminals);

  await loadShell(mkdtempSync(join(tmpdir(), 'jr-'))).saveTerminalResume(joy.window);

  assert.deepEqual(joy.saved(), terminals);
});

test('sessions are written to disk while Joy runs, until its window closes', async (t) => {
  const home = await terminalService(t, [{ id: 'started', resume: claude }]);
  const joy = JoyWindow([{ id: 'started', cwd: '/work' }]);
  const flushes = async (count) => { while (joy.flushed.length < count) await new Promise((resolve) => setTimeout(resolve, 5)); };

  loadShell(home).trackTerminalResume(joy.window, 20);
  await flushes(2);
  joy.close();

  assert.deepEqual(JSON.parse(joy.flushed.at(-1)).terminals, [{ id: 'started', cwd: '/work', resume: claude }]);
  await new Promise((resolve) => setTimeout(resolve, 60));
  const settled = joy.flushed.length;
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(joy.flushed.length, settled);
});

test('a hidden window saves its sessions once more and then rests until it is seen again', async (t) => {
  const home = await terminalService(t, [{ id: 'started', cwd: '/work' }]);
  const joy = JoyWindow([{ id: 'started', cwd: '/work' }]);
  const pause = () => new Promise((resolve) => { setTimeout(resolve, 150); });

  const track = loadShell(home).trackTerminalResume(joy.window, 20);
  track(false);
  await pause();
  assert.equal(joy.flushed.length, 1);
  track(true);
  await pause();
  assert.ok(joy.flushed.length > 2);
  joy.close();
});

function terminalClient(sock) {
  const socket = connect(sock);
  socket.setEncoding('utf8');
  const messages = [];
  let buffer = '';
  socket.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    messages.push(...lines.map((line) => JSON.parse(line)));
  });
  const send = (message) => socket.write(`${JSON.stringify(message)}\n`);
  async function snapshot() {
    const seen = messages.length;
    send({ op: 'resume-snapshot' });
    let reply;
    while (!(reply = messages.slice(seen).find(({ ev }) => ev === 'resume-snapshot'))) await once(socket, 'data');
    return reply.terminals;
  }
  return { socket, send, snapshot };
}

test('the terminal service reports idle shells, running sessions and nothing for a session it cannot identify', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'jr-'));
  const config = join(home, 'config');
  mkdirSync(join(config, 'sessions'), { recursive: true });
  symlinkSync('/bin/sleep', join(home, 'claude'));
  const sock = join(home, 'joy', 'ptyd.sock');
  const daemon = spawn(process.execPath, ['ptyd/daemon.ts'], {
    env: { ...process.env, HOME: home, ZDOTDIR: home, SHELL: '/bin/zsh', JOY_HOME: join(home, 'joy'), CLAUDE_CONFIG_DIR: config },
    stdio: 'ignore',
  });
  t.after(() => daemon.kill());
  let terminal;
  while (!terminal) {
    const candidate = terminalClient(sock);
    terminal = await once(candidate.socket, 'connect').then(() => candidate, () => new Promise((resolve) => setTimeout(resolve, 50)));
  }
  t.after(() => terminal.socket.destroy());
  terminal.socket.on('error', () => undefined);

  terminal.send({ op: 'open', id: 'pane', cwd: home });
  let reported = await terminal.snapshot();
  assert.deepEqual(reported, [{ id: 'pane' }]);

  terminal.send({ op: 'write', id: 'pane', data: `${join(home, 'claude')} 30\r` });
  while (reported.length) reported = await terminal.snapshot();

  const ps = spawn('/bin/ps', ['-A', '-ww', '-o', 'pid=,lstart=,comm='], { env: { LC_ALL: 'C', TZ: 'UTC' } });
  const listing = (await ps.stdout.setEncoding('utf8').toArray()).join('');
  const [, pid, procStart] = new RegExp(`^\\s*(\\d+)\\s+(.{24})\\s+${join(home, 'claude')}$`, 'm').exec(listing);
  writeFileSync(join(config, 'sessions', `${pid}.json`), JSON.stringify({ pid: Number(pid), kind: 'interactive', pidDomain: 'darwin', procStart, sessionId: claude.id }));
  assert.deepEqual(await terminal.snapshot(), [{ id: 'pane', resume: claude }]);

  terminal.send({ op: 'write', id: 'pane', data: '\x03' });
  while (!reported.length || reported[0].resume) reported = await terminal.snapshot();
  assert.deepEqual(reported, [{ id: 'pane' }]);
});
