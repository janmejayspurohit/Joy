import type { Terminal } from '@xterm/xterm';
import { copyTerminalText } from './terminalSelection.ts';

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

export function installTerminalShortcuts(terminal: Pick<Terminal, 'attachCustomKeyEventHandler' | 'input' | 'getSelection' | 'buffer'>, copy = copyTerminalText): void {
  terminal.attachCustomKeyEventHandler((event): boolean => {
    if (event.type !== 'keydown' || event.isComposing) return true;
    if (event.ctrlKey) {
      if (event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== 'c') return true;
      const selected = terminal.getSelection();
      if (!selected) return true;
      event.preventDefault();
      if (!event.repeat) copy(selected);
      return false;
    }

    const input = shortcutInput(event, terminal);
    if (input === undefined) return true;

    event.preventDefault();
    if (!event.repeat || event.altKey) terminal.input(input, true);
    return false;
  });
}
