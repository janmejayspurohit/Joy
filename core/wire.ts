import { open } from 'node:fs/promises';
import type { Socket } from 'node:net';

const MAX_LINE_BYTES = 256 * 1024;

// Lines of JSON, some followed by the files they announce.
export class Wire {
  readonly #socket: Socket;
  readonly #chunks: AsyncIterator<Buffer>;
  #rest: Buffer = Buffer.alloc(0);

  constructor(socket: Socket) {
    this.#socket = socket;
    this.#chunks = socket[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
  }

  send(line: unknown): void {
    if (!this.#socket.destroyed) this.#socket.write(`${JSON.stringify(line)}\n`);
  }

  // Nothing when the other side is gone.
  async line(): Promise<Record<string, unknown> | undefined> {
    let end = this.#rest.indexOf(10);
    while (end < 0) {
      if (this.#rest.length > MAX_LINE_BYTES || !await this.#more()) return undefined;
      end = this.#rest.indexOf(10);
    }
    const line = this.#rest.toString('utf8', 0, end);
    this.#rest = this.#rest.subarray(end + 1);
    return JSON.parse(line) as Record<string, unknown>;
  }

  async save(path: string, size: number): Promise<void> {
    const file = await open(path, 'w', 0o600);
    try {
      for (let left = size; left > 0;) {
        if (!this.#rest.length && !await this.#more()) throw new Error('The connection closed before the file arrived.');
        const part = this.#rest.subarray(0, left);
        await file.writeFile(part);
        this.#rest = this.#rest.subarray(part.length);
        left -= part.length;
      }
    } finally {
      await file.close();
    }
  }

  async #more(): Promise<boolean> {
    try {
      const { value, done } = await this.#chunks.next();
      if (done) return false;
      this.#rest = Buffer.concat([this.#rest, value]);
      return true;
    } catch { return false; }
  }
}
