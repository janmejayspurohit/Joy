import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { isHigh, type Cause, type Numbers, type Pressure, type Sample } from '../web/src/stats/stats.ts';

export type Reading = Numbers & { pressure: number; heat: number };
type Biggest = { most: string; bytes?: number };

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
  judge({ cpu, ram, gpu, pressure, heat }: Reading, now: number): Pressure & { alert: boolean } {
    this.#busySince = cpu >= BUSY_CPU ? this.#busySince ?? now : undefined;
    const busyFor = this.#busySince === undefined ? 0 : now - this.#busySince;
    const signs: Required<Pressure>[] = [
      { level: pressure >= 4 ? 2 : pressure >= 2 || isHigh(ram) ? 1 : 0, cause: 'memory' },
      { level: busyFor >= BUSY_HEAVY_MS ? 2 : isHigh(cpu) ? 1 : 0, cause: 'cpu' },
      { level: heat >= 3 ? 2 : heat === 2 ? 1 : 0, cause: 'heat' },
      { level: isHigh(gpu) ? 1 : 0, cause: 'gpu' },
    ];
    const worst = signs.reduce((a, b) => (b.level > a.level ? b : a));
    // A full but healthy memory is calm too, or the card would never come back on a Mac that keeps it full.
    const calm = pressure < 2 && busyFor < BUSY_LIGHT_MS && heat < 2;
    this.#calmSince = calm ? this.#calmSince ?? now : undefined;
    if (this.#calmSince !== undefined && now - this.#calmSince >= CALM_MS) this.#told = false;
    const alert = worst.level === 2 && !this.#told;
    if (alert) this.#told = true;
    return worst.level > 0 ? { ...worst, alert } : { level: 0, alert };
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
  pressure: Pressure = { level: 0 };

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
    const { alert, ...pressure } = this.#watch.judge(reading, at);
    this.pressure = pressure;
    this.history = [...this.history.filter((known) => at - known.at < HISTORY_MS), sample];
    this.#listener.sample(sample, this.pressure);
    this.#pending.push(sample);
    if (at - this.#averagedAt >= AVERAGE_MS) {
      const mean = (key: keyof Numbers): number => this.#pending.reduce((sum, each) => sum + each[key], 0) / this.#pending.length;
      this.#listener.average({ cpu: mean('cpu'), ram: mean('ram'), gpu: mean('gpu'), up: mean('up'), down: mean('down') });
      this.#pending = [];
      this.#averagedAt = at;
    }
    if (alert && pressure.cause) void this.#explain(pressure.cause, ram).then(this.#listener.alert);
  }

  async #explain(cause: Cause, ram: number): Promise<string> {
    if (cause === 'heat') return 'The Mac is very hot, so macOS slows it down.';
    const { promise, resolve } = Promise.withResolvers<Biggest | undefined>();
    this.#answered = resolve;
    this.#process?.stdin?.write(`${cause}\n`);
    setTimeout(resolve, 3000, undefined).unref();
    const biggest = await promise;
    const most = biggest && ` ${biggest.most} uses the most${biggest.bytes === undefined ? '' : `: ${(biggest.bytes / 1024 ** 3).toFixed(1)} GB`}.`;
    return `${cause === 'memory' ? `Memory is ${Math.round(ram)}% full.` : 'The CPU has been flat out for a minute.'}${most ?? ''}`;
  }
}
