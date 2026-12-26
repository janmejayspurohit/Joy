import { readAssistantSession, type AssistantSession } from '../../../ptyd/sessionIdentity.ts';
import { paneIds, type Pane } from './layout.ts';

const TABS_KEY = 'joy.terms';
const SESSION_KEY = 'joy.terminalSession';
const MAX_PANE_DEPTH = 64;

type LocalStore = Pick<Storage, 'getItem' | 'setItem'>;
type LiveTerminal = { id: string; cwd: string; exit?: number };
export type SavedTerminal = { id: string; cwd: string; resume?: AssistantSession };
type SavedWorkspace = { terminals: SavedTerminal[]; focusedId?: string; empty?: true };
type StartupPlan = { kind: 'reuse'; focusedId?: string } | { kind: 'restore'; terminals: SavedTerminal[] } | { kind: 'default' } | { kind: 'empty' };

function read(storage: Pick<Storage, 'getItem'>, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function isTerminalId(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{1,64}$/.test(value);
}

function isCwd(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('/') && !value.includes('\0');
}

function validWeights(weights: unknown, count: number): boolean {
  return Array.isArray(weights) && weights.length === count && weights.every(weight => typeof weight === 'number' && Number.isFinite(weight) && weight > 0);
}

function isPane(pane: unknown, seen: Set<string>, depth: number): pane is Pane {
  if (!pane || typeof pane !== 'object' || depth > MAX_PANE_DEPTH) return false;
  if ('id' in pane) {
    if (!isTerminalId(pane.id) || seen.has(pane.id)) return false;
    seen.add(pane.id);
    return true;
  }
  if (!('dir' in pane) || (pane.dir !== 'row' && pane.dir !== 'column')) return false;
  if (!('kids' in pane) || !Array.isArray(pane.kids) || pane.kids.length < 2) return false;
  if ('weights' in pane && !validWeights(pane.weights, pane.kids.length)) return false;
  return pane.kids.every(kid => isPane(kid, seen, depth + 1));
}

export function readTerminalTabs(storage: Pick<Storage, 'getItem'>): Pane[] {
  const tabs = read(storage, TABS_KEY);
  if (!Array.isArray(tabs)) return [];
  let seen = new Set<string>();
  return tabs.filter((tab): tab is Pane => {
    const next = new Set(seen);
    if (!isPane(tab, next, 0)) return false;
    seen = next;
    return true;
  });
}

export function readTerminalWorkspace(storage: Pick<Storage, 'getItem'>): SavedWorkspace {
  const state = read(storage, SESSION_KEY);
  if (!state || typeof state !== 'object' || !('terminals' in state) || !Array.isArray(state.terminals)) return { terminals: [] };
  const terminals = new Map<string, SavedTerminal>();
  for (const entry of state.terminals) {
    if (!entry || typeof entry !== 'object' || !isTerminalId(entry.id) || !isCwd(entry.cwd) || terminals.has(entry.id)) continue;
    const resume = readAssistantSession(entry.resume);
    terminals.set(entry.id, { id: entry.id, cwd: entry.cwd, ...(resume && { resume }) });
  }
  const focusedId = 'focusedId' in state && isTerminalId(state.focusedId) && terminals.has(state.focusedId) ? state.focusedId : undefined;
  if ('empty' in state && state.empty === true && state.terminals.length === 0) return { terminals: [], empty: true };
  return { terminals: [...terminals.values()], focusedId };
}

export function saveTerminalWorkspace(storage: LocalStore, tabs: Pane[], ptys: readonly LiveTerminal[], focusedId?: string): void {
  const byId = new Map(ptys.filter(pty => pty.exit === undefined && isCwd(pty.cwd)).map(pty => [pty.id, pty.cwd]));
  const sessions = new Map(readTerminalWorkspace(storage).terminals.map(({ id, resume }) => [id, resume]));
  const terminals = tabs.flatMap(paneIds).flatMap(id => {
    const cwd = byId.get(id);
    return cwd === undefined ? [] : [{ id, cwd, resume: sessions.get(id) }];
  });
  try {
    const layout = JSON.stringify(tabs);
    const workspace = JSON.stringify({
      terminals,
      focusedId: focusedId && byId.has(focusedId) ? focusedId : undefined,
      empty: ptys.length === 0 ? true : undefined,
    });
    if (storage.getItem(TABS_KEY) !== layout) storage.setItem(TABS_KEY, layout);
    if (storage.getItem(SESSION_KEY) !== workspace) storage.setItem(SESSION_KEY, workspace);
  } catch {
    // The current workspace remains usable when storage is unavailable.
  }
}

export function terminalStartupPlan(connection: { connected: boolean; ptyListReady: boolean; ptys: readonly Pick<LiveTerminal, 'id'>[] }, saved: SavedWorkspace): StartupPlan | undefined {
  if (!connection.connected || !connection.ptyListReady) return undefined;
  if (connection.ptys.length > 0) {
    const focusedId = connection.ptys.some(pty => pty.id === saved.focusedId) ? saved.focusedId : undefined;
    return { kind: 'reuse', focusedId };
  }
  if (saved.terminals.length > 0) return { kind: 'restore', terminals: saved.terminals };
  return { kind: saved.empty ? 'empty' : 'default' };
}

export function closeShortcutAction(scope: 'one' | 'all', { ids, shownId, listed }: { ids: string[]; shownId?: string; listed: boolean }): 'quit' | { close: string[] } {
  if (scope === 'all') return { close: ids };
  if (listed && !ids.length) return 'quit';
  return { close: shownId ? [shownId] : [] };
}

export function lostTerminals(saved: SavedWorkspace, previous: ReadonlySet<string>): SavedTerminal[] {
  return saved.terminals.filter(({ id }) => previous.has(id));
}

export function terminalRestoreRequest({ id, cwd, resume }: SavedTerminal, size: { cols: number; rows: number }): { t: 'pty'; op: 'open'; id: string; cwd: string; cols: number; rows: number; resume?: AssistantSession } {
  const session = readAssistantSession(resume);
  return { t: 'pty', op: 'open', id, cwd, cols: size.cols, rows: size.rows, ...(session && { resume: session }) };
}
