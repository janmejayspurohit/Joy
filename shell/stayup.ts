import { spawn, type ChildProcess } from 'node:child_process';
import type { AwakeDuration, AwakeState } from '../web/src/awake.ts';

export class Stayup {
  #command: string;
  #wanted: AwakeDuration | null = null;
  #child: ChildProcess | undefined;
  #stopping = false;
  #failed = false;
  #publish: (state: AwakeState) => void;
  #canPressKeys: () => boolean;

  constructor(command: string, publish: (state: AwakeState) => void, canPressKeys: () => boolean) {
    this.#command = command;
    this.#publish = publish;
    this.#canPressKeys = canPressKeys;
  }

  state(): AwakeState {
    return { duration: this.#wanted, failed: this.#failed, blocked: this.#wanted !== null && !this.#canPressKeys() };
  }

  set(duration: AwakeDuration | null): void {
    if (this.#wanted === duration) return;
    this.#wanted = duration;
    this.#failed = false;
    this.#publish(this.state());
    if (this.#child) this.#stop();
    else this.#start();
  }

  #start(): void {
    const duration = this.#wanted;
    if (duration === null) return;
    // Detached makes the script lead its own process group, so stopping the group also ends its children.
    const child = spawn(this.#command, duration === 'indefinite' ? [] : [String(duration)], { detached: true, stdio: 'ignore' });
    this.#child = child;
    child.once('error', (error) => { console.error('Joy could not start stayup:', error.message); });
    child.once('close', (code) => {
      this.#child = undefined;
      const wasStopping = this.#stopping;
      this.#stopping = false;
      if (!wasStopping) {
        this.#wanted = null;
        this.#failed = code !== 0;
      }
      this.#publish(this.state());
      this.#start();
    });
  }

  #stop(): void {
    const pid = this.#child?.pid;
    if (!pid || this.#stopping) return;
    this.#stopping = true;
    try {
      process.kill(-pid, 'SIGTERM');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') console.error('Joy could not stop stayup:', error);
    }
  }
}
