import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Numbers, Pressure, Sample } from '../web/src/stats/stats.ts';

export type Reading = Numbers & { pressure: number; heat: number };
type Biggest = { most: string; bytes?: number };
export type Cause = 'memory' | 'cpu' | 'heat';

const HISTORY_MS = 70_000;
const CALM_SECONDS = 5;
const WATCHED_SECONDS = 1;
const RESTART_MS = 5000;
// The timer of the helper may be a little early.
const AVERAGE_MS = CALM_SECONDS * 900;

const BUSY_CPU = 90;
const BUSY_LIGHT_MS = 15_000;
const BUSY_HEAVY_MS = 60_000;
const CALM_MS = 60_000;

/** Judges the numbers as macOS does for memory and heat, and the processor by how long it has been flat out. */
export class PressureWatch {
  #busySince: number | undefined;
  #calmSince: number | undefined;
  #told = false;

  /** `alert` is true once, and again only after a calm minute. */
  judge({ cpu, ram, pressure, heat }: Reading, now: number): Pressure & { cause?: Cause; alert: boolean } {
    this.#busySince = cpu >= BUSY_CPU ? this.#busySince ?? now : undefined;
    const busyFor = this.#busySince === undefined ? 0 : now - this.#busySince;
    const signs: { level: Pressure['level']; cause: Cause; reason: string }[] = [
      { level: pressure >= 4 ? 2 : pressure >= 2 ? 1 : 0, cause: 'memory', reason: pressure >= 4 ? 'Memory is nearly full' : 'Memory is getting tight' },
      { level: busyFor >= BUSY_HEAVY_MS ? 2 : busyFor >= BUSY_LIGHT_MS ? 1 : 0, cause: 'cpu', reason: busyFor >= BUSY_HEAVY_MS ? 'The CPU has been flat out for a minute' : 'The CPU is working hard' },
      { level: heat >= 3 ? 2 : heat === 2 ? 1 : 0, cause: 'heat', reason: heat >= 3 ? 'The Mac is very hot' : 'The Mac is getting hot' },
    ];
    const worst = signs.reduce((a, b) => (b.level > a.level ? b : a));
    this.#calmSince = worst.level === 0 ? this.#calmSince ?? now : undefined;
    if (this.#calmSince !== undefined && now - this.#calmSince >= CALM_MS) this.#told = false;
    const alert = worst.level === 2 && !this.#told;
    if (alert) this.#told = true;
    if (worst.level > 0) return { ...worst, alert };
    return { level: 0, reason: ram < 80 && heat === 0 ? 'Plenty of memory free, the Mac is cool' : 'Everything runs smoothly', alert };
  }
}

type Listener = {
  /** Every reading. */
  sample: (sample: Sample, pressure: Pressure) => void;
  /** The average of the last five seconds. */
  average: (numbers: Numbers) => void;
  alert: (reason: string) => void;
};

/** Reads the Mac through one small helper: every five seconds, or every second while someone watches the graphs. */
export class MacStats {
  #helper: string;
  #listener: Listener;
  #process: ChildProcess | undefined;
  #restart: NodeJS.Timeout | undefined;
  #watch = new PressureWatch();
  #pending: Sample[] = [];
  #averagedAt = 0;
  #answered: ((biggest: Biggest) => void) | undefined;
  history: Sample[] = [];
  pressure: Pressure = { level: 0, reason: '' };

  constructor(helper: string, listener: Listener) {
    this.#helper = helper;
    this.#listener = listener;
  }

  run(on: boolean): void {
    if (!on) { this.#stop(); return; }
    if (this.#process) return;
    const helper = spawn(this.#helper, [], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.#process = helper;
    helper.on('error', () => undefined);
    helper.stdin.on('error', () => undefined);
    createInterface({ input: helper.stdout }).on('line', (line) => {
      if (this.#process !== helper) return;
      const message = JSON.parse(line) as Reading | Biggest;
      if ('most' in message) this.#answered?.(message);
      else this.#take(message);
    });
    helper.on('close', () => {
      if (this.#process !== helper) return;
      this.#stop();
      this.#restart = setTimeout(() => this.run(true), RESTART_MS);
    });
  }

  watch(watched: boolean): void {
    this.#process?.stdin?.write(`${watched ? WATCHED_SECONDS : CALM_SECONDS}\n`);
  }

  #stop(): void {
    clearTimeout(this.#restart);
    const helper = this.#process;
    this.#process = undefined;
    helper?.stdin?.end();
    this.history = [];
    this.#pending = [];
  }

  #take(reading: Reading): void {
    const at = Date.now();
    const { cpu, ram, gpu, up, down } = reading;
    const sample = { at, cpu, ram, gpu, up, down };
    const { alert, cause, level, reason } = this.#watch.judge(reading, at);
    this.pressure = { level, reason };
    this.history = [...this.history.filter((known) => at - known.at < HISTORY_MS), sample];
    this.#listener.sample(sample, this.pressure);
    this.#pending.push(sample);
    if (at - this.#averagedAt >= AVERAGE_MS) {
      const mean = (key: keyof Numbers): number => this.#pending.reduce((sum, each) => sum + each[key], 0) / this.#pending.length;
      this.#listener.average({ cpu: mean('cpu'), ram: mean('ram'), gpu: mean('gpu'), up: mean('up'), down: mean('down') });
      this.#pending = [];
      this.#averagedAt = at;
    }
    if (alert && cause) void this.#explain(cause, reason, ram).then(this.#listener.alert);
  }

  async #explain(cause: Cause, reason: string, ram: number): Promise<string> {
    if (cause === 'heat') return `${reason}, so macOS slows it down.`;
    const { promise, resolve } = Promise.withResolvers<Biggest | undefined>();
    this.#answered = resolve;
    this.#process?.stdin?.write(`${cause}\n`);
    setTimeout(resolve, 3000, undefined).unref();
    const biggest = await promise;
    const most = biggest && ` ${biggest.most} uses the most${biggest.bytes === undefined ? '' : `: ${(biggest.bytes / 1024 ** 3).toFixed(1)} GB`}.`;
    return `${cause === 'memory' ? `Memory is ${Math.round(ram)}% full.` : `${reason}.`}${most ?? ''}`;
  }
}
