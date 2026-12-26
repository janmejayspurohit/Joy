import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { UI_ORIGIN } from './origin.ts';
import type { PreviewRegistry } from './preview.ts';
import type { PtyConnection, PtyMessage } from './ptyclient.ts';

export type ClientMessage = { t: string; [k: string]: unknown };

export type CoreServerOptions = {
  port: number;
  token: string;
  preview?: PreviewRegistry;
  hello: () => Record<string, unknown>;
  openPty?: (reply: (m: PtyMessage) => void) => PtyConnection;
  onClient: (m: ClientMessage) => void;
};

const MAX_PAYLOAD = 16 * 1024 * 1024;
const MAX_PTY_PENDING_BYTES = 512 * 1024;
const MAX_CORE_PENDING_BYTES = 8 * 1024 * 1024;
const pendingTerminalReplays = new WeakMap<WebSocket, number>();

export type CoreServer = { port: number; broadcast: (m: unknown) => void; close: () => Promise<void> };

export function startCoreServer(o: CoreServerOptions): Promise<CoreServer> {
  if (!o.token) return Promise.reject(new Error('Joy requires a Core credential.'));
  const http = createServer(function req(rq: IncomingMessage, rs: ServerResponse) {
    let url: URL;
    try { url = new URL(rq.url ?? '/', 'http://127.0.0.1'); }
    catch { return json(rs, 400, { error: 'invalid URL' }); }
    if (o.preview && url.pathname.startsWith('/preview-media/')) return void o.preview.serve(url.pathname.slice('/preview-media/'.length), rq, rs);
    json(rs, 404, { error: 'unknown' });
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  const authed = new Set<WebSocket>();

  function broadcast(m: unknown): void {
    const data = JSON.stringify(m);
    authed.forEach((ws) => { sendFrame(ws, data); });
  }
  function broadcastPreviews(): void { broadcast({ t: 'preview', previews: o.preview?.all() }); }
  const unsubscribePreviews = o.preview?.onChange(broadcastPreviews);

  async function submitPreview(m: ClientMessage, request: string, reply: (m: unknown) => void): Promise<void> {
    const preview = o.preview;
    try {
      const selected = preview && typeof m.id === 'string' && Array.isArray(m.fileIds)
        && await preview.select(m.id, m.fileIds, m.feedback, m.images, m.comments);
      reply({ t: 'preview.select.result', request, error: selected ? undefined : 'This preview selection is no longer available.' });
      if (selected) broadcastPreviews();
    } catch {
      reply({ t: 'preview.select.result', request, error: 'Joy could not deliver this preview answer. Try submitting again.' });
    }
  }

  http.on('upgrade', function upgrade(rq, sock, head) {
    const origin = rq.headers.origin ?? '';
    if (origin && !UI_ORIGIN.test(origin)) {
      sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    wss.handleUpgrade(rq, sock, head, function done(ws) { wss.emit('connection', ws); });
  });
  wss.on('connection', function conn(ws: WebSocket) {
    const timer = setTimeout(function late() { ws.close(4401, 'no hello'); }, 3000);
    const reply = function reply(m: unknown): void { sendFrame(ws, JSON.stringify(m)); };
    let pty: PtyConnection | undefined;
    function replyPty(m: PtyMessage): void {
      if (ws.readyState !== ws.OPEN) return;
      if (pendingWithoutTerminalReplay(ws) >= MAX_PTY_PENDING_BYTES) { ws.terminate(); return; }
      const frame = JSON.stringify({ ...m, t: 'pty' });
      const replayBytes = m.ev === 'data' && m.replay === true ? Buffer.byteLength(frame) : 0;
      if (replayBytes <= MAX_PTY_PENDING_BYTES) { sendFrame(ws, frame); return; }
      if (pendingTerminalReplays.has(ws)) { ws.terminate(); return; }
      // A scrollback snapshot can be larger than the live output queue limit.
      pendingTerminalReplays.set(ws, replayBytes);
      ws.send(frame, function replaySent(): void { pendingTerminalReplays.delete(ws); });
    }
    ws.on('error', function invalid() { ws.terminate(); });
    ws.on('message', function msg(raw, binary) {
      const m = !binary && readClientMessage(raw);
      if (!m) { ws.close(1007, 'invalid message'); return; }
      if (!authed.has(ws)) {
        if (m.t !== 'hello' || !matchesToken(m.token, o.token)) { ws.close(4401, 'bad token'); return; }
        clearTimeout(timer);
        authed.add(ws);
        reply({ t: 'hello', ...o.hello(), previews: o.preview?.all() ?? [] });
        return;
      }
      try {
        if (m.t === 'preview.select') {
          if (typeof m.request === 'string') void submitPreview(m, m.request, reply);
          return;
        }
        if (m.t === 'preview.seen') {
          o.preview?.markSeen(String(m.id));
          broadcastPreviews();
          return;
        }
        if (m.t === 'pty' && o.openPty) {
          if (m.op === 'resume-snapshot') return;
          pty ??= o.openPty(replyPty);
          const { t, ...request } = m;
          pty.send(request);
          return;
        }
        o.onClient(m);
      } catch {
        reply({ t: 'error', message: 'Joy could not handle that request.' });
      }
    });
    ws.on('close', function gone() { clearTimeout(timer); pty?.close(); authed.delete(ws); });
  });
  return new Promise(function listen(resolve, reject) {
    function failed(error: Error): void { unsubscribePreviews?.(); reject(error); }
    http.once('error', failed);
    http.listen(o.port, '127.0.0.1', function up() {
      http.removeListener('error', failed);
      const address = http.address();
      resolve({
        port: address && typeof address !== 'string' ? address.port : o.port,
        broadcast,
        close(): Promise<void> {
          unsubscribePreviews?.();
          wss.clients.forEach(function bye(ws) { ws.close(1012, 'restart'); });
          return new Promise(function shut(r) { http.close(function closed() { r(); }); });
        },
      });
    });
  });
}

function matchesToken(value: unknown, expected: string | undefined): boolean {
  if (typeof value !== 'string' || !expected || value.length !== expected.length) return false;
  const candidate = Buffer.from(value, 'utf8');
  const known = Buffer.from(expected, 'utf8');
  return candidate.length === known.length && timingSafeEqual(candidate, known);
}

function readClientMessage(raw: RawData): ClientMessage | undefined {
  try {
    const value: unknown = JSON.parse(String(raw));
    if (!value || typeof value !== 'object' || !('t' in value) || typeof value.t !== 'string') return undefined;
    return value as ClientMessage;
  } catch {
    return undefined;
  }
}

function pendingWithoutTerminalReplay(ws: WebSocket): number {
  return ws.bufferedAmount - (pendingTerminalReplays.get(ws) ?? 0);
}

function sendFrame(ws: WebSocket, frame: string): void {
  if (ws.readyState !== ws.OPEN) return;
  if (pendingWithoutTerminalReplay(ws) >= MAX_CORE_PENDING_BYTES) { ws.terminate(); return; }
  ws.send(frame);
}

function json(rs: ServerResponse, status: number, body: unknown): void {
  rs.writeHead(status, { 'content-type': 'application/json' });
  rs.end(JSON.stringify(body));
}
