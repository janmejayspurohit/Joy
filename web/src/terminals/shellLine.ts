import type { Terminal } from '@xterm/xterm';

type Line = { cells: string[]; cursor: number };
type Edit = 'ArrowLeft' | 'ArrowRight' | 'Backspace';
export type ShellTerminal = Pick<Terminal, 'buffer' | 'modes' | 'cols'>;

// Long enough for a slow connection to show the last key press.
const ECHO_MS = 1000;
const inWord = (cell: string | undefined): boolean => cell !== undefined && /^[\p{L}\p{N}_]/u.test(cell);

/** Shells ask for bracketed paste only while they wait for a command. Claude also asks to hear about focus. */
export function isShellPrompt({ buffer, modes }: ShellTerminal): boolean {
  return buffer.active.type === 'normal' && modes.bracketedPasteMode && !modes.sendFocusMode;
}

/** The line with the cursor, together with the rows it wraps over. */
function readLine({ buffer: { active }, cols }: ShellTerminal): Line {
  const cursorRow = active.baseY + active.cursorY;
  let row = cursorRow;
  while (row > 0 && active.getLine(row)?.isWrapped) row -= 1;
  const cells: string[] = [];
  let cursor = 0;
  do {
    const line = active.getLine(row);
    for (let x = 0; x < cols; x += 1) {
      if (row === cursorRow && x === active.cursorX) cursor = cells.length;
      const cell = line?.getCell(x);
      // The second half of a wide character has no width of its own.
      if (cell?.getWidth()) cells.push(cell.getChars() || ' ');
    }
    if (row === cursorRow && active.cursorX >= cols) cursor = cells.length;
    row += 1;
  } while (active.getLine(row)?.isWrapped);
  return { cells, cursor };
}

function wordStart({ cells, cursor }: Line): number {
  let at = cursor;
  while (at > 0 && !inWord(cells[at - 1])) at -= 1;
  while (at > 0 && inWord(cells[at - 1])) at -= 1;
  return at;
}

function wordEnd({ cells, cursor }: Line): number {
  let at = cursor;
  while (at < cells.length && !inWord(cells[at])) at += 1;
  while (inWord(cells[at])) at += 1;
  return at;
}

/**
 * Turns "a word" and "the line" into plain arrows and Backspaces, which every shell understands whatever its settings.
 * A shell ignores the ones that would go into its prompt.
 */
export function shellLineKeys(terminal: ShellTerminal, now = () => performance.now()): { keys: (edit: Edit, whole: boolean) => string; reset: () => void } {
  let last: { edit: Edit; line: Line; at: number } | undefined;

  function keys(edit: Edit, whole: boolean): string {
    // A key that is held repeats faster than a distant shell answers, so it goes on from where the last one ends.
    const line = last?.edit === edit && now() - last.at < ECHO_MS ? last.line : readLine(terminal);
    const { cells, cursor } = line;
    const target = edit === 'ArrowRight' ? wordEnd(line) : whole ? 0 : wordStart(line);
    const left = edit === 'Backspace' ? [...cells.slice(0, target), ...cells.slice(cursor)] : cells;
    last = { edit, line: { cells: left, cursor: target }, at: now() };
    const arrow = terminal.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[';
    const key = { ArrowLeft: `${arrow}D`, ArrowRight: `${arrow}C`, Backspace: '\x7f' }[edit];
    return key.repeat(Math.abs(target - cursor));
  }

  return { keys, reset: () => { last = undefined; } };
}
