import { watch, type FSWatcher } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

type Waiting = { terminal: string; messages: { text: string; typed: () => void }[]; watcher: FSWatcher };

// The turn is over. With "shell" a command it started still runs in the background.
const FINISHED = new Set<unknown>(['idle', 'shell']);

// Pasted as one line, so nothing in the message acts as a key before Return.
export function messageKeys(text: string): string[] {
  return [`\x1b[200~${text.replace(/[\s\p{Cc}]+/gu, ' ').trim()}\x1b[201~`, '\r'];
}

// Sends a message to a Claude chat by typing it into its terminal.
export class ClaudeMessages {
  #waiting = new Map<number, Waiting>();
  readonly #type: (terminal: string, text: string) => void;
  readonly #sessions: string;

  constructor(type: (terminal: string, text: string) => void, sessions = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'sessions')) {
    this.#type = type;
    this.#sessions = sessions;
  }

  async canReach(pid: number): Promise<boolean> {
    return typeof await this.#status(pid) === 'string';
  }

  // Resolves once the message is typed, which is when Claude has finished its turn.
  send({ pid, terminal }: { pid: number; terminal: string }, text: string): Promise<void> {
    const waiting = this.#waiting.get(pid) ?? { terminal, messages: [], watcher: this.#watch(pid) };
    this.#waiting.set(pid, waiting);
    return new Promise((typed) => {
      waiting.messages.push({ text, typed });
      void this.#deliver(pid);
    });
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
    if (!FINISHED.has(await this.#status(pid))) return;
    const waiting = this.#waiting.get(pid);
    if (!waiting) return;
    this.forget(pid);
    this.#type(waiting.terminal, waiting.messages.map(({ text }) => text).join(' '));
    waiting.messages.forEach(({ typed }) => typed());
  }

  async #status(pid: number): Promise<unknown> {
    try { return (JSON.parse(await readFile(join(this.#sessions, `${pid}.json`), 'utf8')) as { status?: unknown }).status; }
    catch { return undefined; }
  }
}
