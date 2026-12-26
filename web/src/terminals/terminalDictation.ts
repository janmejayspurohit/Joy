import type { Terminal } from '@xterm/xterm';

const TERMINAL_DOUBLE_SPACE_INTERVAL_MS = 200;

export type TerminalDictationTarget = {
  element: HTMLTextAreaElement;
  insert: (text: string, submit?: boolean) => boolean;
  onDetach: (fn: () => void) => () => void;
};
type RegisteredTarget = TerminalDictationTarget & { acceptsInput: () => boolean; space: () => void };
const targets = new WeakMap<EventTarget, RegisteredTarget>();
let recoveredDictation = '';
const recoveryListeners = new Set<() => void>();

export function readRecoveredDictation(): string {
  return recoveredDictation;
}

export function subscribeRecoveredDictation(listener: () => void): () => void {
  recoveryListeners.add(listener);
  return function unsubscribe(): void { recoveryListeners.delete(listener); };
}

export function preserveTerminalDictation(text: string): void {
  recoveredDictation = recoveredDictation ? `${recoveredDictation}\n\n${text}` : text;
  recoveryListeners.forEach(listener => listener());
}

export function clearRecoveredDictation(): void {
  recoveredDictation = '';
  recoveryListeners.forEach(listener => listener());
}

export function registerTerminalDictationTarget(terminal: Pick<Terminal, 'textarea' | 'options' | 'input' | 'paste'>, isAlive: () => boolean): () => void {
  const element = terminal.textarea;
  if (!element) return () => undefined;
  const detachListeners = new Set<() => void>();

  const acceptsInput = function acceptsInput(): boolean {
    return targets.get(element) === target && element.isConnected && !terminal.options.disableStdin && isAlive();
  };

  const target: RegisteredTarget = {
    element,
    acceptsInput,
    space(): void {
      if (acceptsInput()) terminal.input(' ', true);
    },
    insert(text, submit = false): boolean {
      const transcript = text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
      if (!transcript || !acceptsInput()) return false;
      terminal.paste(transcript);
      if (submit && acceptsInput()) terminal.input('\r', true);
      return true;
    },
    onDetach(fn): () => void {
      if (targets.get(element) === target) detachListeners.add(fn);
      return function unsubscribe(): void { detachListeners.delete(fn); };
    },
  };
  targets.set(element, target);
  return function unregister(): void {
    if (targets.get(element) === target) targets.delete(element);
    const listeners = [...detachListeners];
    detachListeners.clear();
    listeners.forEach((listener) => listener());
  };
}

export function getTerminalDictationTarget(target: EventTarget | null): TerminalDictationTarget | undefined {
  if (!target) return undefined;
  const terminal = targets.get(target);
  return terminal?.acceptsInput() ? terminal : undefined;
}

type SpaceTaps = { handle: (event: KeyboardEvent, target: TerminalDictationTarget) => void; flush: () => void; cancel: () => void };

export function terminalSpaceTaps(start: (target: TerminalDictationTarget) => void): SpaceTaps {
  let pending: { at: number; target: TerminalDictationTarget; timer: ReturnType<typeof setTimeout> } | undefined;

  function cancel(): void {
    clearTimeout(pending?.timer);
    pending = undefined;
  }

  function flush(): void {
    if (!pending) return;
    const first = pending.target;
    cancel();
    const registered = targets.get(first.element);
    if (registered === first) registered.space();
  }

  function handle(event: KeyboardEvent, target: TerminalDictationTarget): void {
    if (event.repeat) {
      flush();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (pending?.target === target && event.timeStamp - pending.at <= TERMINAL_DOUBLE_SPACE_INTERVAL_MS) {
      cancel();
      start(target);
      return;
    }
    flush();
    pending = { target, at: event.timeStamp, timer: setTimeout(flush, TERMINAL_DOUBLE_SPACE_INTERVAL_MS) };
  }

  return { handle, flush, cancel };
}
