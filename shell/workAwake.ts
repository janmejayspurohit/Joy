import { powerMonitor, powerSaveBlocker } from 'electron';

const BATTERY_MS = 10 * 60_000;
const PLUGGED_IN_MS = 30 * 60_000;

/** Keeps the Mac from falling asleep while a terminal prints, and for a while after. Then macOS decides. */
export class WorkAwake {
  #blocker: number | undefined;
  #timer: NodeJS.Timeout | undefined;
  #printedAt = 0;

  constructor() {
    for (const change of ['on-battery', 'on-ac'] as const) powerMonitor.on(change, () => this.#wait());
  }

  printed(): void {
    this.#printedAt = Date.now();
    this.#blocker ??= powerSaveBlocker.start('prevent-app-suspension');
    this.#wait();
  }

  #wait(): void {
    if (this.#blocker === undefined) return;
    clearTimeout(this.#timer);
    const limit = powerMonitor.isOnBatteryPower() ? BATTERY_MS : PLUGGED_IN_MS;
    this.#timer = setTimeout(() => this.#release(), this.#printedAt + limit - Date.now());
  }

  #release(): void {
    if (this.#blocker !== undefined) powerSaveBlocker.stop(this.#blocker);
    this.#blocker = undefined;
  }
}
