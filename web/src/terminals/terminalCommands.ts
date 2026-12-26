import { core, type PtyInfo } from '../client.ts';
import { loadTerminalFont, terminalTypeface } from '../fonts.ts';
import { paneRects, placePanes, type Intent, type SplitDir } from './layout.ts';
import { readTerminalTabs, readTerminalWorkspace, terminalRestoreRequest, type SavedTerminal } from './terminalSession.ts';
import { measureTerminalSizes } from './terminalSizing.ts';

export const intents = new Map<string, Intent>();
const pendingOpens = new Map<string, SavedTerminal>();
const DEFAULT_TERMINAL_SIZE = { cols: 120, rows: 30 };
const focusListeners = new Set<() => void>();
let focusedId = typeof window === 'undefined' ? undefined : readTerminalWorkspace(window.localStorage).focusedId;

export function focusTerminal(id: string | undefined): void {
  focusedId = id;
  focusListeners.forEach((fn) => fn());
}

export function subscribeFocus(fn: () => void): () => void {
  focusListeners.add(fn);
  return () => focusListeners.delete(fn);
}

// A split that Core has not opened yet resolves to the pane it was split from.
export function resolvePane(id: string | undefined, ids: string[]): string | undefined {
  let at = id;
  while (at && !ids.includes(at)) at = intents.get(at)?.target;
  return at;
}

export function openTerminal(cwd: string, split?: Intent): string {
  const id = `t${crypto.randomUUID().slice(0, 8)}`;
  if (split) intents.set(id, split);
  focusTerminal(id);
  requestTerminalOpen({ id, cwd });
  return id;
}

export function requestTerminalOpen(terminal: SavedTerminal): void {
  const wasEmpty = pendingOpens.size === 0;
  pendingOpens.set(terminal.id, terminal);
  if (wasEmpty) void flushTerminalOpens();
}

async function flushTerminalOpens(): Promise<void> {
  const { terminalFont, terminalFontSize, terminalFontWeight } = core.snap.settings ?? {};
  const typeface = terminalTypeface(terminalFont, terminalFontSize, terminalFontWeight);
  await loadTerminalFont(typeface);
  const batch = new Map(pendingOpens);
  pendingOpens.clear();
  const ids = [...new Set([...core.snap.ptys.map((pty) => pty.id), ...intents.keys(), ...batch.keys()])];
  const wanted = placePanes(readTerminalTabs(localStorage), ids, intents).flatMap((tab) => paneRects(tab)).filter((rect) => batch.has(rect.id));
  const area = document.querySelector<HTMLElement>('.term-panes');
  const sizes = area ? measureTerminalSizes(area, wanted, typeface) : undefined;
  batch.forEach((terminal, id) => core.send(terminalRestoreRequest(terminal, sizes?.get(id) ?? DEFAULT_TERMINAL_SIZE)));
}

export function splitTerminal(dir: SplitDir, ptys: PtyInfo[], cwd: string): void {
  const ids = ptys.map((p) => p.id);
  const pending = focusedId !== undefined && intents.has(focusedId);
  const target = pending ? focusedId : resolvePane(focusedId, ids) ?? ids.at(-1);
  const from = ptys.find((p) => p.id === resolvePane(target, ids));
  openTerminal(from?.cwd ?? cwd, target ? { target, dir } : undefined);
}

export function getFocusedTerminal(): string | undefined {
  return focusedId;
}
