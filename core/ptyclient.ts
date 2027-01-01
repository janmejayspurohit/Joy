import { connect, type Socket } from 'node:net';
import { whenFree } from './keyHold.ts';
import { PTYD_SOCK } from './paths.ts';

export type PtyMessage = Record<string, unknown> & { ev: string };
export type PtyConnection = { send(m: Record<string, unknown>): void; close(): void };

const MAX_INPUT_CHARS = 512 * 1024;
// All the input that may wait at once, so a huge paste or a stuck daemon cannot fill the memory.
const MAX_PENDING_INPUT_CHARS = 4 * 1024 * 1024;
const MAX_RESPONSE_CHARS = 13 * 1024 * 1024;
// Counted in whole characters, so none is cut in half. Escaped as JSON, a piece still fits in one request.
const INPUT_PIECE = /[^]{1,65536}/gu;

function requests(m: Record<string, unknown>): Record<string, unknown>[] {
  if (m.op !== 'write' || typeof m.data !== 'string') return [m];
  return (m.data.match(INPUT_PIECE) ?? []).map((data) => ({ ...m, data }));
}

export class PtyClient implements PtyConnection {
  #sock: Socket | undefined;
  #connected = false;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #path: string;
  #onMessage: (m: PtyMessage) => void;

  constructor(onMessage: (m: PtyMessage) => void, path = PTYD_SOCK) {
    this.#onMessage = onMessage;
    this.#path = path;
    this.#connect();
  }

  #connect(): void {
    this.#retry = undefined;
    const s = connect(this.#path);
    this.#sock = s;
    let buf = '';
    s.setEncoding('utf8');
    s.on('connect', () => { this.#connected = true; this.send({ op: 'list' }); });
    s.on('data', (d: string) => {
      buf += d;
      let from = 0;
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n', from)) {
        if (i - from > MAX_RESPONSE_CHARS || s.destroyed) { s.destroy(); return; }
        let message: unknown;
        try { message = JSON.parse(buf.slice(from, i)); }
        catch { s.destroy(); return; }
        if (!message || typeof message !== 'object' || !('ev' in message) || typeof message.ev !== 'string') { s.destroy(); return; }
        from = i + 1;
        this.#onMessage(message as PtyMessage);
      }
      buf = buf.slice(from);
      if (buf.length > MAX_RESPONSE_CHARS) s.destroy();
    });
    s.on('error', () => s.destroy());
    s.on('close', () => {
      if (this.#sock !== s) return;
      this.#sock = undefined;
      this.#retry = setTimeout(() => this.#connect(), 1000).unref();
      if (this.#connected) {
        this.#connected = false;
        this.#onMessage({ ev: 'resync' });
      }
    });
  }

  send(m: Record<string, unknown>): void {
    if (m.op === 'write' && typeof m.id === 'string') whenFree(m.id, () => this.#send(m));
    else this.#send(m);
  }

  #send(m: Record<string, unknown>): void {
    const socket = this.#sock;
    if (!socket || !this.#connected || socket.destroyed) {
      if (m.op !== 'list' && m.op !== 'detach' && m.op !== 'ack') this.#onMessage({ ev: 'error', message: 'The terminal daemon is reconnecting.' });
      return;
    }
    const lines = requests(m).map((request) => JSON.stringify(request));
    const pending = lines.reduce((total, { length }) => total + length, socket.writableLength);
    if (lines.some(({ length }) => length > MAX_INPUT_CHARS) || pending > MAX_PENDING_INPUT_CHARS) {
      this.#onMessage({ ev: 'error', message: 'The terminal request is too large or the terminal is busy.' });
      return;
    }
    for (const line of lines) socket.write(`${line}\n`);
  }

  close(): void {
    clearTimeout(this.#retry);
    const socket = this.#sock;
    this.#sock = undefined;
    this.#connected = false;
    socket?.destroy();
  }
}
