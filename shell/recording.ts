import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Turns what is said while Joy is off screen into a text file. Every finished phrase is saved at once, so a crash loses little. */
export class Recording {
  #dir: string;
  #fallbackDir: string;
  #name: string;
  #committed = '';
  #latest = '';
  #saving: Promise<unknown> = Promise.resolve();

  constructor(dir: string, fallbackDir: string, started = new Date()) {
    this.#dir = dir;
    this.#fallbackDir = fallbackDir;
    // The Swedish format is the ISO date and time in local time.
    this.#name = `${started.toLocaleString('sv-SE').replaceAll(':', '.')}.txt`;
  }

  hear(text: string, final: boolean): void {
    const spoken = text.trim();
    if (!spoken) return;
    this.#latest = this.#committed ? `${this.#committed} ${spoken}` : spoken;
    if (!final) return;
    this.#committed = this.#latest;
    this.#saving = this.#saving.then(() => this.#write(this.#dir)).catch(() => undefined);
  }

  /** Saves the last words and returns the file, or undefined when nothing was said. */
  async finish(): Promise<string | undefined> {
    await this.#saving;
    if (!this.#latest) return undefined;
    // macOS can refuse access to the user's folders.
    return this.#write(this.#dir).catch(() => this.#write(this.#fallbackDir));
  }

  async #write(dir: string): Promise<string> {
    const path = join(dir, this.#name);
    await mkdir(dir, { recursive: true });
    await writeFile(path, `${this.#latest}\n`, { mode: 0o600 });
    return path;
  }
}
