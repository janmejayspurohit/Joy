import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  closeShortcutAction,
  lostTerminals,
  readTerminalTabs,
  readTerminalWorkspace,
  saveTerminalWorkspace,
  terminalRestoreRequest,
  terminalStartupPlan,
} from '../web/src/terminals/terminalSession.ts';

function localStore() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

const first = { id: 'first', cwd: '/work/current' };
const second = { id: 'second', cwd: '/work/other' };
const finished = { id: 'finished', cwd: '/work/finished', exit: 0 };
const layout = [{ dir: 'row', kids: [{ id: first.id }, { id: second.id }], weights: [0.65, 0.35] }, { id: finished.id }];

test('a fresh terminal daemon restores working directories, split weights and focus without a command', () => {
  const storage = localStore();
  saveTerminalWorkspace(storage, layout, [second, first, finished], second.id);

  const saved = readTerminalWorkspace(storage);
  const plan = terminalStartupPlan({ connected: true, ptyListReady: true, ptys: [] }, saved);

  assert.deepEqual(readTerminalTabs(storage), layout);
  assert.equal(saved.focusedId, second.id);
  assert.deepEqual(plan, { kind: 'restore', terminals: [{ id: first.id, cwd: first.cwd }, { id: second.id, cwd: second.cwd }] });
  const sizes = [{ cols: 62, rows: 34 }, { cols: 32, rows: 34 }];
  assert.deepEqual(plan.terminals.map((term, index) => terminalRestoreRequest(term, sizes[index])), [
    { t: 'pty', op: 'open', id: 'first', cwd: '/work/current', cols: 62, rows: 34 },
    { t: 'pty', op: 'open', id: 'second', cwd: '/work/other', cols: 32, rows: 34 },
  ]);
});

test('reconnection waits for the daemon list and reuses its live terminals', () => {
  const saved = { terminals: [first, second], focusedId: first.id };

  assert.equal(terminalStartupPlan({ connected: false, ptyListReady: true, ptys: [] }, saved), undefined);
  assert.equal(terminalStartupPlan({ connected: true, ptyListReady: false, ptys: [] }, saved), undefined);
  assert.deepEqual(terminalStartupPlan({ connected: true, ptyListReady: true, ptys: [first] }, saved), { kind: 'reuse', focusedId: first.id });
  assert.deepEqual(terminalStartupPlan({ connected: true, ptyListReady: true, ptys: [second] }, saved), { kind: 'reuse', focusedId: undefined });
});

test('explicitly closing all panes preserves the empty workspace', () => {
  const storage = localStore();
  const connection = { connected: true, ptyListReady: true, ptys: [] };
  assert.deepEqual(terminalStartupPlan(connection, readTerminalWorkspace(storage)), { kind: 'default' });
  saveTerminalWorkspace(storage, layout, [first, second], second.id);
  saveTerminalWorkspace(storage, [], []);

  assert.deepEqual(readTerminalTabs(storage), []);
  assert.deepEqual(terminalStartupPlan(connection, readTerminalWorkspace(storage)), { kind: 'empty' });
});

test('malformed saved tabs are ignored and restoration only consumes validated directory metadata', () => {
  const storage = localStore();
  storage.setItem('joy.terms', JSON.stringify([null, { id: 'first' }, { id: 'first' }, { dir: 'row', kids: [{ id: 'bad' }], weights: [1] }]));
  storage.setItem('joy.terminalSession', JSON.stringify({
    focusedId: 'missing',
    terminals: [null, { id: 'bad', cwd: 'relative' }, { id: 'bad', cwd: '/nul\0dir' }, { id: 'first', cwd: '/work/current', cmd: 'ignored' }, { id: 'first', cwd: '/other' }],
  }));

  assert.deepEqual(readTerminalTabs(storage), [{ id: 'first' }]);
  assert.deepEqual(readTerminalWorkspace(storage), { terminals: [{ id: 'first', cwd: '/work/current' }], focusedId: undefined });
  storage.setItem('joy.terminalSession', 'invalid JSON');
  assert.deepEqual(readTerminalWorkspace(storage), { terminals: [] });
});

test('changing the layout keeps the session saved for each open pane and drops closed panes', () => {
  const storage = localStore();
  const claude = { provider: 'claude', id: '0b0e7a52-6c5e-4f0e-9d53-0f6f7a1f2c11' };
  const codex = { provider: 'codex', id: '7f3f2f0c-2a53-4a4e-8a86-2f0d5b7f9e22' };
  storage.setItem('joy.terminalSession', JSON.stringify({ terminals: [{ ...first, resume: claude }, { ...second, resume: codex }] }));

  saveTerminalWorkspace(storage, [{ id: first.id }], [{ ...first, cwd: '/work/moved' }], first.id);

  assert.deepEqual(readTerminalWorkspace(storage), { terminals: [{ id: first.id, cwd: '/work/moved', resume: claude }], focusedId: first.id });
});

test('terminals lost to a terminal service crash come back with their sessions', () => {
  const resume = { provider: 'claude', id: '0b0e7a52-6c5e-4f0e-9d53-0f6f7a1f2c11' };
  const saved = { terminals: [{ id: first.id, cwd: first.cwd, resume }, { id: second.id, cwd: second.cwd }], focusedId: first.id };

  assert.deepEqual(lostTerminals(saved, new Set([first.id])), [{ id: first.id, cwd: first.cwd, resume }]);
  assert.deepEqual(lostTerminals(saved, new Set()), []);
});

test('Command+W closes the focused terminal and quits only when a confirmed list has none', () => {
  const open = { ids: [first.id, second.id], shownId: second.id, listed: true };

  assert.deepEqual(closeShortcutAction('one', open), { close: [second.id] });
  assert.deepEqual(closeShortcutAction('all', open), { close: [first.id, second.id] });
  assert.equal(closeShortcutAction('one', { ids: [], listed: true }), 'quit');
  assert.deepEqual(closeShortcutAction('one', { ids: [], listed: false }), { close: [] });
  assert.deepEqual(closeShortcutAction('all', { ids: [], listed: true }), { close: [] });
});
