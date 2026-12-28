import { createServer, type Socket } from 'node:net';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import pty, { type IPty } from 'node-pty';
import { SCROLLBACK_CODE_UNITS, Scrollback } from './scrollback.ts';
import { shellCwd } from './cwd.ts';
import { captureAssistantSessions } from './assistantSessions.ts';
import { readAssistantSession, type AssistantSession } from './sessionIdentity.ts';
import { observeTerminalTitle, type TerminalTitle } from './terminalTitle.ts';
import { PTYD_SOCK, ensureDirs } from '../core/paths.ts';
import { FLOW_ACK_CHARS, FLOW_PAUSE_CHARS, FLOW_TOTAL_CHARS } from './flow.ts';

const MAX_QUEUED_BYTES = 512 * 1024;
const PAUSE_QUEUED_BYTES = MAX_QUEUED_BYTES / 2;
const MAX_REQUEST_CHARS = 512 * 1024;
const CWD_DEBOUNCE_MS = 120;
const LOGIN_DIR = fileURLToPath(new URL('./login/', import.meta.url));
const BIN_DIR = fileURLToPath(new URL('./bin', import.meta.url));

type CwdProbe = { timer?: ReturnType<typeof setTimeout>; running: boolean; pending: boolean };
type Term = { id: string; title: string; cwd: string; proc: IPty; buf: Scrollback; viewers: Set<Socket>; acked: Map<Socket, number>; paused?: boolean; cwdProbe?: CwdProbe; terminalTitle?: TerminalTitle; exit?: number };
type Req = { op: string; id?: string; cwd?: string; cols?: number; rows?: number; title?: string; data?: string; fromOffset?: number; cmd?: string; subscription?: number; flow?: boolean; offset?: number; resume?: AssistantSession };

const terms = new Map<string, Term>();
const clients = new Set<Socket>();
const queuedReplays = new WeakMap<Socket, number>();

function send(s: Socket, data: string, replay = false): boolean {
  if (s.destroyed) return false;
  const pendingReplay = queuedReplays.get(s) ?? 0;
  const replayBytes = replay ? Buffer.byteLength(data) : 0;
  const largeReplay = replayBytes > MAX_QUEUED_BYTES;
  // Disconnect a slow reader so it can recover from scrollback instead of buffering unbounded output.
  if (s.writableLength - pendingReplay >= MAX_QUEUED_BYTES || (largeReplay && pendingReplay > 0)) {
    s.destroy();
    return false;
  }
  if (largeReplay) {
    queuedReplays.set(s, replayBytes);
    s.write(data, function replaySent(): void { queuedReplays.delete(s); });
  } else {
    s.write(data);
  }
  return true;
}

function frame(m: unknown): string {
  return `${JSON.stringify(m)}\n`;
}

function broadcast(m: unknown, receivers = clients): void {
  if (!receivers.size) return;
  const data = frame(m);
  receivers.forEach(function each(c) { send(c, data); });
}

function info(t: Term): Record<string, unknown> {
  return { id: t.id, title: t.title, cwd: t.cwd, exit: t.exit };
}

function behindBy(t: Term): number {
  let most = 0;
  t.acked.forEach((offset) => { most = Math.max(most, t.buf.end - offset); });
  return most;
}

// Framing can make short lines many times larger than their characters, so the bytes on the socket count too.
function socketFull(t: Term): boolean {
  for (const s of t.acked.keys()) if (s.writableLength - (queuedReplays.get(s) ?? 0) > PAUSE_QUEUED_BYTES) return true;
  return false;
}

// A command waits for a lagging window instead of outrunning it until the connection is dropped.
function pace(t: Term): void {
  const behind = behindBy(t);
  if (behind <= FLOW_ACK_CHARS) {
    if (t.paused) { t.paused = false; t.proc.resume(); }
    return;
  }
  if (t.paused) return;
  let total = 0;
  terms.forEach((term) => { total += behindBy(term); });
  if (behind <= FLOW_PAUSE_CHARS && total <= FLOW_TOTAL_CHARS && !socketFull(t)) return;
  t.paused = true;
  t.proc.pause();
}

function stopViewing(t: Term, s: Socket): void {
  t.viewers.delete(s);
  if (t.acked.delete(s)) pace(t);
}

function scheduleCwdProbe(term: Term): void {
  const probe = term.cwdProbe;
  if (!probe || term.exit !== undefined || terms.get(term.id) !== term) return;
  if (probe.running) { probe.pending = true; return; }
  clearTimeout(probe.timer);
  probe.timer = setTimeout(() => {
    probe.timer = undefined;
    probe.running = true;
    void shellCwd(term.proc.pid).then(cwd => {
      if (!cwd || cwd === term.cwd || term.exit !== undefined || terms.get(term.id) !== term) return;
      term.cwd = cwd;
      broadcast({ ev: 'cwd', term: info(term) });
    }).finally(() => {
      probe.running = false;
      if (!probe.pending) return;
      probe.pending = false;
      scheduleCwdProbe(term);
    });
  }, CWD_DEBOUNCE_MS).unref();
}

function shellEnv(): Record<string, string> {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  // Left set, it would turn every Electron app started from a pane into plain Node.
  delete env.ELECTRON_RUN_AS_NODE;
  // Joy started over SSH would send its terminals' previews to the Mac that connection came from.
  delete env.LC_JOY;
  // An app opened from the Dock has no locale, and shells then garble anything beyond ASCII.
  env.LANG ??= 'en_US.UTF-8';
  return Object.assign(env, { TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Joy', JOY_EXEC: process.execPath, PATH: `${env.PATH}:${BIN_DIR}` });
}

function open(r: Req, id: string): Term {
  const env = shellEnv();
  const shell = r.cmd ? '/bin/zsh' : (process.env.SHELL ?? '/bin/zsh');
  const trackAssistants = !r.cmd && basename(shell) === 'zsh';
  if (trackAssistants) {
    env.JOY_TERMINAL_ZDOTDIR = env.ZDOTDIR ?? '';
    env.ZDOTDIR = LOGIN_DIR;
    env.JOY_TERMINAL_RESUME_PROVIDER = r.resume?.provider ?? '';
    env.JOY_TERMINAL_RESUME_ID = r.resume?.id ?? '';
  }
  env.JOY_TERMINAL = id;
  const proc = pty.spawn(shell, r.cmd ? ['-lc', r.cmd] : ['-l'], { cols: r.cols ?? 100, rows: r.rows ?? 30, cwd: r.cwd ?? process.env.HOME, env, name: 'xterm-256color' });
  const t: Term = { id, title: r.title ?? (r.cmd ? r.cmd.slice(0, 40) : 'zsh'), cwd: r.cwd ?? String(process.env.HOME), proc, buf: new Scrollback(SCROLLBACK_CODE_UNITS), viewers: new Set(), acked: new Map() };
  if (!r.cmd) t.cwdProbe = { running: false, pending: false };
  if (trackAssistants) t.terminalTitle = { partial: '' };
  terms.set(id, t);
  proc.onData(function data(chunk) {
    if (t.terminalTitle) observeTerminalTitle(t.terminalTitle, chunk);
    const offset = t.buf.push(chunk);
    broadcast({ ev: 'data', id, offset, chunk }, t.viewers);
    pace(t);
  });
  proc.onExit(function exited(e) {
    clearTimeout(t.cwdProbe?.timer);
    t.exit = e.exitCode;
    if (terms.get(id) === t) broadcast({ ev: 'exit', id, code: e.exitCode });
  });
  broadcast({ ev: 'opened', term: info(t) });
  scheduleCwdProbe(t);
  return t;
}

function handle(s: Socket, r: Req): void {
  const t = r.id ? terms.get(r.id) : undefined;
  if (r.op === 'open') {
    // A window that lost its terminals can ask twice, so a repeated request returns the running terminal.
    send(s, frame({ ev: 'ack', op: 'open', term: info(t ?? open(r, r.id ?? `t${randomUUID()}`)) }));
    return;
  }
  if (r.op === 'list') {
    send(s, frame({ ev: 'list', terms: [...terms.values()].map(info) }));
    terms.forEach(scheduleCwdProbe);
    return;
  }
  if (r.op === 'resume-snapshot') {
    const panes = [...terms.values()].filter(term => term.exit === undefined)
      .map(term => ({ id: term.id, pid: term.proc.pid, codexTitle: term.terminalTitle?.codexTitle }));
    void captureAssistantSessions(panes).then(
      terminals => { send(s, frame({ ev: 'resume-snapshot', terminals })); },
      () => { send(s, frame({ ev: 'resume-snapshot', terminals: [] })); },
    );
    return;
  }
  if (r.op === 'stop') stop();
  if (r.op === 'detach') { if (t) stopViewing(t, s); return; }
  if (r.op === 'ack') {
    if (t?.acked.has(s) && r.offset !== undefined) { t.acked.set(s, r.offset); pace(t); }
    return;
  }
  if (!t) { send(s, frame({ ev: 'error', id: r.id, message: 'Terminal is no longer available.' })); return; }
  if (r.op === 'write' && r.data && t.exit === undefined) {
    t.proc.write(r.data);
    if (/[\r\n]/.test(r.data)) scheduleCwdProbe(t);
  }
  if (r.op === 'resize' && r.cols && r.rows && t.exit === undefined) t.proc.resize(r.cols, r.rows);
  if (r.op === 'attach') {
    const b = t.buf.from(r.fromOffset ?? 0);
    t.acked.delete(s);
    if (send(s, frame({ ev: 'data', id: t.id, offset: b.offset, chunk: b.text, replay: true, subscription: r.subscription }), true)) {
      t.viewers.add(s);
      if (r.flow) t.acked.set(s, b.offset);
    }
    pace(t);
  }
  if (r.op === 'close') {
    terms.delete(t.id);
    clearTimeout(t.cwdProbe?.timer);
    t.viewers.clear();
    // A program that ignores the hangup must not stay blocked on output nobody will read.
    t.acked.clear();
    pace(t);
    if (t.exit === undefined) t.proc.kill();
    broadcast({ ev: 'closed', id: t.id });
  }
}

function readRequest(line: string): Req | undefined {
  try {
    const value: unknown = JSON.parse(line);
    if (!value || typeof value !== 'object' || !('op' in value) || typeof value.op !== 'string') return undefined;
    const request = value as Req;
    const strings = [request.id, request.cwd, request.title, request.data, request.cmd];
    const dimensions = [request.cols, request.rows];
    const counters = [request.fromOffset, request.subscription, request.offset];
    if (request.flow !== undefined && typeof request.flow !== 'boolean') return undefined;
    if (strings.some((item) => item !== undefined && typeof item !== 'string')) return undefined;
    if (dimensions.some((item) => item !== undefined && (!Number.isSafeInteger(item) || item < 1 || item > 1024))) return undefined;
    if (counters.some((item) => item !== undefined && (!Number.isSafeInteger(item) || item < 0))) return undefined;
    if (request.resume !== undefined) {
      const resume = readAssistantSession(request.resume);
      if (!resume || request.op !== 'open' || request.cmd !== undefined) return undefined;
      request.resume = resume;
    }
    return request;
  } catch { return undefined; }
}

function stop(): void {
  terms.forEach((t) => t.proc.kill());
  process.exit(0);
}

export function startPtyd(): void {
  ensureDirs();
  rmSync(PTYD_SOCK, { force: true });
  const server = createServer(function conn(s) {
    clients.add(s);
    let buf = '';
    s.setEncoding('utf8');
    s.on('data', function onData(d: string) {
      buf += d;
      let from = 0;
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n', from)) {
        if (i - from > MAX_REQUEST_CHARS || s.destroyed) { s.destroy(); return; }
        const request = readRequest(buf.slice(from, i));
        from = i + 1;
        if (!request) { send(s, frame({ ev: 'error', message: 'Invalid terminal request.' })); continue; }
        try { handle(s, request); }
        catch { send(s, frame({ ev: 'error', id: request.id, message: 'Joy could not complete the terminal request.' })); }
      }
      buf = buf.slice(from);
      if (buf.length > MAX_REQUEST_CHARS) s.destroy();
    });
    s.on('close', function gone() { clients.delete(s); terms.forEach((term) => stopViewing(term, s)); });
    s.on('error', function err() { s.destroy(); });
  });
  server.listen(PTYD_SOCK);
  process.on('SIGTERM', stop);
}
