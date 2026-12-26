import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { DOUBLE_SPACE_INTERVAL_MS, type SpaceShortcut, type SpaceShortcutState } from '../web/src/voice/spaceKeys.ts';

export class SpaceShortcutMonitor {
  #process: ChildProcess | undefined;
  #state: SpaceShortcutState = 'starting';
  #onSpace: (gesture: SpaceShortcut) => void;
  #onState: (state: SpaceShortcutState) => void;

  constructor(
    onSpace: (gesture: SpaceShortcut) => void,
    onState: (state: SpaceShortcutState) => void,
  ) {
    this.#onSpace = onSpace;
    this.#onState = onState;
  }

  get state(): SpaceShortcutState { return this.#state; }

  start(executable: string): void {
    if (this.#process) return;
    this.#publish('starting');
    const child = spawn(executable, ['--watch-space', String(DOUBLE_SPACE_INTERVAL_MS)], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.#process = child;
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (message) => {
      if (this.#process !== child) return;
      if (message === 'space' || message === 'double-space') this.#onSpace(message);
      if (message === 'ready' || message === 'permission' || message === 'unavailable') this.#publish(message);
    });
    child.stdin.on('error', () => {
      if (this.#process === child) this.#publish('unavailable');
    });
    child.on('error', () => {
      if (this.#process === child) this.#publish('unavailable');
    });
    child.on('close', () => {
      if (this.#process !== child) return;
      this.#process = undefined;
      // The helper leaves when it lacks the permission, and is started again once that is granted.
      if (this.#state !== 'permission') this.#publish('unavailable');
    });
  }

  stop(): void {
    const child = this.#process;
    this.#process = undefined;
    child?.stdin?.end();
    child?.kill('SIGTERM');
  }

  resetTaps(): void {
    if (this.#state === 'ready') this.#process?.stdin?.write('\n');
  }

  #publish(state: SpaceShortcutState): void {
    if (this.#state === state) return;
    this.#state = state;
    this.#onState(state);
  }
}
