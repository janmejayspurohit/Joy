import { open, rename, writeFile, type FileHandle } from 'node:fs/promises';
import { Writable } from 'node:stream';

const MAX_LOG_BYTES = 5 * 1024 * 1024;

export class RotatingLog extends Writable {
  #path: string;
  #limit: number;
  #file?: FileHandle;
  #size = 0;
  #reportedFailure = false;

  constructor(path: string, limit = MAX_LOG_BYTES) {
    super();
    this.#path = path;
    this.#limit = limit;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error) => void): void {
    void this.#append(chunk).then(() => {
      this.#reportedFailure = false;
      done();
    }, async () => {
      if (!this.#reportedFailure) console.error(`Could not write Joy runtime log ${this.#path}.`);
      this.#reportedFailure = true;
      await this.#close().catch(() => undefined);
      done();
    });
  }

  override _final(done: (error?: Error) => void): void {
    void this.#close().then(() => done(), (error: Error) => done(error));
  }

  async #open(): Promise<FileHandle> {
    if (this.#file) return this.#file;
    const file = await open(this.#path, 'a+', 0o600);
    this.#file = file;
    this.#size = (await file.stat()).size;
    return file;
  }

  async #close(): Promise<void> {
    const file = this.#file;
    this.#file = undefined;
    await file?.close();
  }

  async #append(chunk: Buffer): Promise<void> {
    let file = await this.#open();
    let offset = 0;
    while (offset < chunk.length) {
      if (this.#size >= this.#limit) {
        await this.#rotate(file);
        file = await this.#open();
      }
      const length = Math.min(chunk.length - offset, this.#limit - this.#size);
      await file.writeFile(chunk.subarray(offset, offset + length));
      this.#size += length;
      offset += length;
    }
  }

  async #rotate(file: FileHandle): Promise<void> {
    const previous = `${this.#path}.1`;
    if (this.#size > this.#limit) {
      // Legacy logs can already exceed the limit before the first rotation.
      const tail = Buffer.alloc(this.#limit);
      const read = await file.read(tail, 0, this.#limit, this.#size - this.#limit);
      await writeFile(previous, tail.subarray(0, read.bytesRead), { mode: 0o600 });
      await file.truncate(0);
      this.#size = 0;
      return;
    }
    await this.#close();
    await rename(this.#path, previous);
  }
}
