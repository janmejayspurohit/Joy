import { connect, type Socket } from 'node:net';
import { PTYD_SOCK } from './paths.ts';

export type PtyMessage = Record<string, unknown> & { ev: string };
export type PtyConnection = { send(m: Record<string, unknown>): void; close(): void };

const MAX_INPUT_CHARS = 512 * 1024;
const MAX_PENDING_INPUT_BYTES = 512 * 1024;
const MAX_RESPONSE_CHARS = 13 * 1024 * 1024;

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
    const socket = this.#sock;
    if (!socket || !this.#connected || socket.destroyed) {
      if (m.op !== 'list' && m.op !== 'detach' && m.op !== 'ack') this.#onMessage({ ev: 'error', message: 'The terminal daemon is reconnecting.' });
      return;
    }
    const line = JSON.stringify(m);
    if (line.length > MAX_INPUT_CHARS || socket.writableLength >= MAX_PENDING_INPUT_BYTES) {
      this.#onMessage({ ev: 'error', message: 'The terminal request is too large or the terminal is busy.' });
      return;
    }
    socket.write(`${line}\n`);
  }

  close(): void {
    clearTimeout(this.#retry);
    const socket = this.#sock;
    this.#sock = undefined;
    this.#connected = false;
    socket?.destroy();
  }
}
