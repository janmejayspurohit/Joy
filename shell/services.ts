import { utilityProcess, type UtilityProcess } from 'electron';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { join } from 'node:path';
import { LOG_DIR, PTYD_SOCK } from '../core/paths.ts';
import { RotatingLog } from './rotatingLog.ts';

const PTYD_START_TRIES = 100;
const PTYD_START_POLL_MS = 50;
const CORE_STOP_MS = 1500;
const STABLE_MS = 60_000;
const MAX_RESTART_MS = 30_000;

type CoreReady = { port: number };
export type CoreLink = CoreReady & { token: string };

// Starts the terminal daemon and Core, and brings either back if it stops.
export class Services {
  readonly #appDir: string;
  readonly #onPrinted: () => void;
  readonly #token = randomBytes(24).toString('hex');
  readonly #coreLog = new RotatingLog(join(LOG_DIR, 'core.log'));
  #core: UtilityProcess | undefined;
  #corePort = 0;
  #coreFailures = 0;
  #ptyd: Socket | undefined;
  #stopping = false;

  constructor(appDir: string, onPrinted: () => void) {
    this.#appDir = appDir;
    this.#onPrinted = onPrinted;
  }

  async start(): Promise<CoreLink> {
    const [core] = await Promise.all([this.#startCore(), this.#watchPtyd()]);
    return { ...core, token: this.#token };
  }

  // A drawing that waits for its answer would be gone after a restart.
  hasWaitingPreviews(): Promise<boolean> {
    return new Promise((resolve) => {
      const core = this.#core;
      core?.on('message', function answer(message: { waiting?: boolean }) {
        if (message.waiting === undefined) return;
        core.off('message', answer);
        resolve(message.waiting);
      });
      core?.postMessage('waiting-previews');
    });
  }

  restartCore(): void {
    this.#stopCore();
  }

  // Terminals live in the daemon, so only a full quit ends them.
  stop({ keepTerminals }: { keepTerminals: boolean }): void {
    this.#stopping = true;
    this.#stopCore();
    if (keepTerminals) this.#ptyd?.destroy();
    else this.#ptyd?.end('{"op":"stop"}\n');
  }

  // kill() blocks the whole app until Core is gone, so it is only for a Core that does not answer.
  #stopCore(): void {
    const core = this.#core;
    core?.postMessage('stop');
    setTimeout(() => core?.kill(), CORE_STOP_MS).unref();
  }

  #startCore(): Promise<CoreReady> {
    return new Promise((ready) => {
      const startedAt = Date.now();
      const core = utilityProcess.fork(join(this.#appDir, 'core.mjs'), [], {
        serviceName: 'Joy Core', stdio: 'pipe',
        // A restarted Core must come back on the port the open window already uses.
        env: { ...process.env, JOY_PORT: String(this.#corePort), JOY_TOKEN: this.#token },
      });
      this.#core = core;
      core.stdout?.pipe(this.#coreLog, { end: false });
      core.stderr?.pipe(this.#coreLog, { end: false });
      core.once('message', (started: CoreReady) => {
        this.#corePort = started.port;
        ready(started);
        core.on('message', (message) => { if (message === 'printed') this.#onPrinted(); });
      });
      core.once('exit', (code) => {
        if (this.#stopping) return;
        this.#coreFailures = Date.now() - startedAt > STABLE_MS ? 1 : this.#coreFailures + 1;
        console.warn(`Core exited with ${code}.`);
        setTimeout(() => { if (!this.#stopping) void this.#startCore().then(ready); }, Math.min(MAX_RESTART_MS, 100 * 2 ** this.#coreFailures));
      });
    });
  }

  // The open connection doubles as the crash signal, whether this run or an earlier one started the daemon.
  async #watchPtyd(): Promise<void> {
    let link = await connected();
    if (!link) {
      this.#spawnPtyd();
      for (let tries = 0; !link && tries < PTYD_START_TRIES; tries += 1) {
        await new Promise((resolve) => { setTimeout(resolve, PTYD_START_POLL_MS); });
        link = await connected();
      }
    }
    if (!link) throw new Error('The terminal daemon did not start.');
    if (this.#stopping) { link.destroy(); return; }
    this.#ptyd = link;
    link.resume();
    link.on('error', () => link.destroy());
    link.once('close', () => {
      if (this.#stopping) return;
      console.warn('The terminal daemon stopped.');
      this.#watchPtyd().catch((error: Error) => console.error(error.message));
    });
  }

  #spawnPtyd(): void {
    const log = openSync(join(LOG_DIR, 'ptyd.log'), 'a', 0o600);
    spawn(process.execPath, [join(this.#appDir, 'ptyd.mjs')], {
      detached: true, stdio: ['ignore', log, log], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    }).unref();
    closeSync(log);
  }
}

function connected(): Promise<Socket | undefined> {
  return new Promise((resolve) => {
    const socket = createConnection(PTYD_SOCK);
    socket.once('connect', () => { socket.removeAllListeners('error'); resolve(socket); });
    socket.once('error', () => resolve(undefined));
  });
}
