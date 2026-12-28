import type { Terminal } from '@xterm/xterm';
import { isShellPrompt, shellLineKeys, type ShellTerminal } from './shellLine.ts';
import { copyTerminalText } from './terminalSelection.ts';

const CLEAR_STEP_MS = 16;
const BEFORE_CURSOR = '\x15'.repeat(50);
const AFTER_CURSOR = '\x0b'.repeat(50);
// Claude takes a longer burst of keys for pasted text, so they go in small groups. This is enough for 1,000 lines.
const CLEAR_ALL = [BEFORE_CURSOR, AFTER_CURSOR, ...Array<string>(19).fill(BEFORE_CURSOR)];

function shortcutInput(event: KeyboardEvent, terminal: Pick<Terminal, 'buffer'>): string | undefined {
  if (event.altKey) {
    if (event.shiftKey || event.metaKey) return undefined;
    switch (event.key) {
      case 'ArrowLeft': return '\x1bb';
      case 'ArrowRight': return '\x1bf';
      case 'Backspace': return '\x1b\x7f';
      case 'Delete': return '\x1bd';
      default: return undefined;
    }
  }
  if (event.shiftKey) {
    // Send Alt+Return so terminal editors can distinguish it from submit.
    return !event.metaKey && event.key === 'Enter' ? '\x1b\r' : undefined;
  }
  if (!event.metaKey) return undefined;

  switch (event.key) {
    case 'ArrowLeft': return terminal.buffer.active.type === 'alternate' ? '\x1b[H' : '\x01';
    case 'ArrowRight': return terminal.buffer.active.type === 'alternate' ? '\x1b[F' : '\x05';
    case 'Backspace':
    case 'Delete': return '\x15';
    default: return undefined;
  }
}

export function installTerminalShortcuts(terminal: Pick<Terminal, 'attachCustomKeyEventHandler' | 'input' | 'getSelection'> & ShellTerminal, copy = copyTerminalText): void {
  const shellLine = shellLineKeys(terminal);
  function shellInput({ key, altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent): string | undefined {
    const moves = altKey && !metaKey && (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Backspace');
    const clears = metaKey && !altKey && key === 'Backspace';
    if (ctrlKey || shiftKey || !(moves || clears) || !isShellPrompt(terminal)) return undefined;
    return shellLine.keys(key, clears) || undefined;
  }

  let clearing: ReturnType<typeof setTimeout> | undefined;
  function clearAll([keys, ...rest] = CLEAR_ALL): void {
    terminal.input(keys, true);
    if (rest.length) clearing = setTimeout(() => clearAll(rest), CLEAR_STEP_MS);
  }

  terminal.attachCustomKeyEventHandler((event): boolean => {
    if (event.type !== 'keydown' || event.isComposing) return true;
    // A key pressed while the input is still being cleared belongs to what comes next.
    if (!event.repeat) clearTimeout(clearing);
    const inShell = shellInput(event);
    if (inShell === undefined) shellLine.reset();
    if (event.ctrlKey) {
      if (event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== 'c') return true;
      const selected = terminal.getSelection();
      if (!selected) return true;
      event.preventDefault();
      if (!event.repeat) copy(selected);
      return false;
    }

    const deletes = event.key === 'Backspace' || event.key === 'Delete';
    if (deletes && event.metaKey && event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (!event.repeat) clearAll();
      return false;
    }

    const input = inShell ?? shortcutInput(event, terminal);
    if (input === undefined) return true;

    event.preventDefault();
    if (!event.repeat || event.altKey || deletes) terminal.input(input, true);
    return false;
  });
}
