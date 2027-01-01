import { powerSaveBlocker } from 'electron';
import type { AwakeDuration } from '../web/src/awake.ts';

const HOUR_MS = 60 * 60_000;

/** The coffee cup: keeps the Mac and its screen on for as long as the user says. */
export class Stayup {
  #duration: AwakeDuration | null = null;
  #blocker: number | undefined;
  #timer: NodeJS.Timeout | undefined;
  #publish: (duration: AwakeDuration | null) => void;

  constructor(publish: (duration: AwakeDuration | null) => void) {
    this.#publish = publish;
  }

  get duration(): AwakeDuration | null {
    return this.#duration;
  }

  set(duration: AwakeDuration | null): void {
    if (this.#duration === duration) return;
    this.#duration = duration;
    clearTimeout(this.#timer);
    if (duration !== null) this.#blocker ??= powerSaveBlocker.start('prevent-display-sleep');
    else if (this.#blocker !== undefined) {
      powerSaveBlocker.stop(this.#blocker);
      this.#blocker = undefined;
    }
    if (typeof duration === 'number') this.#timer = setTimeout(() => this.set(null), duration * HOUR_MS);
    this.#publish(duration);
  }
}
