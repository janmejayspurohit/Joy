import { watch, type FSWatcher } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

type Waiting = { terminal: string; messages: Map<string, string>; watcher: FSWatcher };

// Sends a message to a Claude chat by typing it into its terminal.
export class ClaudeMessages {
  #waiting = new Map<number, Waiting>();
  readonly #type: (terminal: string, ...keys: string[]) => void;
  readonly #sessions: string;

  constructor(type: (terminal: string, ...keys: string[]) => void, sessions = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'sessions')) {
    this.#type = type;
    this.#sessions = sessions;
  }

  async canReach(pid: number): Promise<boolean> {
    return typeof await this.#status(pid) === 'string';
  }

  // A later message with the same id replaces one that has not been typed yet.
  send({ pid, terminal }: { pid: number; terminal: string }, id: string, text: string): void {
    const waiting = this.#waiting.get(pid) ?? { terminal, messages: new Map<string, string>(), watcher: this.#watch(pid) };
    waiting.messages.delete(id);
    waiting.messages.set(id, text.replace(/[\s\p{Cc}]+/gu, ' ').trim());
    this.#waiting.set(pid, waiting);
    void this.#deliver(pid);
  }

  forget(pid: number): void {
    this.#waiting.get(pid)?.watcher.close();
    this.#waiting.delete(pid);
  }

  // Claude rewrites its session file whenever its state changes.
  #watch(pid: number): FSWatcher {
    return watch(this.#sessions, (_event, file) => { if (!file || file.startsWith(`${pid}.json`)) void this.#deliver(pid); });
  }

  // In the middle of a turn Claude can be asking for permission, and Return would grant it.
  async #deliver(pid: number): Promise<void> {
    if (await this.#status(pid) !== 'idle') return;
    const waiting = this.#waiting.get(pid);
    if (!waiting) return;
    this.forget(pid);
    this.#type(waiting.terminal, `\x1b[200~${[...waiting.messages.values()].join(' ')}\x1b[201~`, '\r');
  }

  async #status(pid: number): Promise<unknown> {
    try { return (JSON.parse(await readFile(join(this.#sessions, `${pid}.json`), 'utf8')) as { status?: unknown }).status; }
    catch { return undefined; }
  }
}
