import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';

const RESTART_MS = 5000;

/** One of Joy's small programs. It ends with Joy, answers in lines, and starts again if it fails. */
export class Helper {
  #program: string;
  #heard: (line: string) => void;
  #process: ChildProcess | undefined;
  #restart: NodeJS.Timeout | undefined;
  #opening: string | undefined;

  constructor(program: string, heard: (line: string) => void) {
    this.#program = program;
    this.#heard = heard;
  }

  /** `opening` is the first thing it is told, also when it starts again. */
  run(on: boolean, opening?: string): void {
    this.#opening = opening;
    if (!on) { this.#stop(); return; }
    if (!this.#process) this.#start();
    if (opening) this.tell(opening);
  }

  tell(command: string): void {
    this.#process?.stdin?.write(`${command}\n`);
  }

  #start(): void {
    const helper = spawn(this.#program, [], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.#process = helper;
    helper.on('error', () => undefined);
    helper.stdin.on('error', () => undefined);
    createInterface({ input: helper.stdout }).on('line', (line) => { if (this.#process === helper) this.#heard(line); });
    helper.on('close', () => {
      if (this.#process !== helper) return;
      this.#stop();
      this.#restart = setTimeout(() => this.run(true, this.#opening), RESTART_MS);
    });
  }

  #stop(): void {
    clearTimeout(this.#restart);
    const helper = this.#process;
    this.#process = undefined;
    helper?.stdin?.end();
  }
}
