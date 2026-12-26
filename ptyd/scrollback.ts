export const SCROLLBACK_CODE_UNITS = 2 * 1024 * 1024;

const ESCAPE_SEQUENCE = /\x1b(?:\[[ -?]*[@-~]?|\][^\x07\x18\x1a\x1b\x9c]*(?:[\x07\x18\x1a\x9c]|\x1b\\)?|[PX^_][^\x18\x1a\x1b\x9c]*(?:[\x18\x1a\x9c]|\x1b\\)?|[ -/]*[0-~]?)/g;
const DEC_MODE = /^\x1b\[\?([\d;]+)([hl])$/;
const PARTIAL_ESCAPE = /^\x1b(?:\[[ -?]*|[ -/]*)$/;
const STRING_END = /(?:[\x18\x1a\x9c]|\x1b\\)$/;
const MAX_ESCAPE_PREFIX = 256;

function replayPrefix(sequence: string): string {
  if (PARTIAL_ESCAPE.test(sequence)) {
    if (sequence.length <= MAX_ESCAPE_PREFIX) return sequence;
    return sequence.startsWith('\x1b[') ? '\x1b[0?' : sequence.slice(0, MAX_ESCAPE_PREFIX);
  }
  if (STRING_END.test(sequence)) return '';
  // Discard a clipped control string's payload through its original terminator.
  if (sequence.startsWith('\x1b]')) return sequence.endsWith('\x07') ? '' : '\x1b]x';
  return /^\x1b[PX^_]/.test(sequence) ? '\x1b_' : '';
}

export class Scrollback {
  #cap: number;
  #text = '';
  #start = 0;
  // A full-screen program switches modes once, so a replay must restate the ones that were trimmed.
  #modes = new Map<string, string>();
  #partial = '';

  constructor(capBytes: number) {
    this.#cap = capBytes;
  }

  get end(): number {
    return this.#start + this.#text.length;
  }

  push(chunk: string): number {
    this.#text += chunk;
    if (this.#text.length > this.#cap) {
      const drop = this.#text.length - this.#cap;
      this.#remember(this.#text.slice(0, drop));
      this.#text = this.#text.slice(drop);
      this.#start += drop;
    }
    return this.end;
  }

  from(offset: number): { offset: number; text: string } {
    const at = Math.max(0, offset - this.#start);
    const restored = offset < this.#start
      ? [...this.#modes].map(([mode, state]) => `\x1b[?${mode}${state}`).join('') + this.#partial : '';
    return { offset: this.#start + this.#text.length, text: restored + this.#text.slice(at) };
  }

  #remember(dropped: string): void {
    const text = this.#partial + dropped;
    this.#partial = '';
    for (const match of text.matchAll(ESCAPE_SEQUENCE)) {
      const [sequence] = match;
      const mode = DEC_MODE.exec(sequence);
      if (mode) mode[1].split(';').forEach((value) => this.#modes.set(value, mode[2]));
      if (sequence === '\x1bc') this.#modes.clear();
      if ((match.index ?? 0) + sequence.length === text.length) this.#partial = replayPrefix(sequence);
    }
  }
}
