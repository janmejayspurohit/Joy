import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installTerminalShortcuts } from '../web/src/terminals/shortcuts.ts';

const COMMAND = 'git commit -m fix ~/code/Joy/web-src/App.tsx --no-verify';

// A shell with its prompt, which answers arrows and Backspaces only when told to.
function shell({ prompt = 'me ~ $ ', typed = COMMAND, cols = 200, modes = {}, type = 'normal' } = {}) {
  const state = { typed: [...typed], cursor: typed.length, sent: '' };
  const cells = () => [...prompt, ...state.typed];
  const active = {
    type, baseY: 0,
    get cursorX() { return (prompt.length + state.cursor) % cols; },
    get cursorY() { return Math.floor((prompt.length + state.cursor) / cols); },
    getLine: (row) => (row * cols > cells().length ? undefined : { isWrapped: row > 0, getCell: (x) => ({ getWidth: () => 1, getChars: () => cells()[row * cols + x] ?? '' }) }),
  };
  let handle;
  installTerminalShortcuts({
    cols, buffer: { active }, modes: { bracketedPasteMode: true, sendFocusMode: false, applicationCursorKeysMode: false, ...modes },
    attachCustomKeyEventHandler(fn) { handle = fn; }, input(keys) { state.sent += keys; }, getSelection: () => '',
  });
  function answer() {
    for (const [key] of state.sent.matchAll(/\x1b[[O][CD]|\x7f/g)) {
      if (key === '\x7f') { if (state.cursor) state.typed.splice(state.cursor -= 1, 1); }
      else state.cursor = Math.max(0, Math.min(state.typed.length, state.cursor + (key.endsWith('C') ? 1 : -1)));
    }
    state.sent = '';
  }
  const press = (key, mods) => handle({ type: 'keydown', key, preventDefault() {}, ...mods });
  return { state, press, answer, text: () => state.typed.join('') };
}
const alt = { altKey: true };
const meta = { metaKey: true };

test('Option and the arrows stop at every word, also inside a path and over wrapped rows', () => {
  for (const cols of [200, 20]) {
    const { state, press, answer } = shell({ cols });
    const stops = (key, times) => Array.from({ length: times }, () => { press(key, alt); answer(); return state.cursor; });
    assert.deepEqual(stops('ArrowLeft', 13), [50, 47, 41, 37, 33, 29, 25, 20, 14, 12, 4, 0, 0]);
    press('Escape', {});
    assert.deepEqual(stops('ArrowRight', 12), [3, 10, 13, 17, 24, 28, 32, 36, 40, 44, 49, 56]);
  }
});

test('a held key does not wait for the shell to answer', () => {
  const { state, press, answer, text } = shell();
  for (let i = 0; i < 4; i += 1) press('ArrowLeft', { ...alt, repeat: i > 0 });
  answer();
  assert.equal(state.cursor, 37);
  press('Backspace', alt);
  press('Backspace', { ...alt, repeat: true });
  answer();
  assert.equal(text(), 'git commit -m fix ~/code/Joy/App.tsx --no-verify');
});

test('another key, such as Control+C, makes it look at the line again', () => {
  const { state, press, answer } = shell();
  press('ArrowLeft', alt);
  answer();
  press('c', { ctrlKey: true });
  state.cursor = 18;
  press('ArrowLeft', alt);
  answer();
  assert.equal(state.cursor, 14);
});

test('Option+Backspace deletes a word, and Command+Backspace only what is before the cursor', () => {
  const { state, press, answer, text } = shell();
  press('Backspace', alt);
  answer();
  assert.equal(text(), COMMAND.slice(0, 50));
  state.cursor = 44;
  press('Backspace', meta);
  answer();
  assert.equal(text(), COMMAND.slice(44, 50));
});

test('arrows follow the shell into application mode', () => {
  const { state, press } = shell({ typed: 'ab', modes: { applicationCursorKeysMode: true } });
  press('ArrowLeft', alt);
  assert.equal(state.sent, '\x1bOD\x1bOD');
});

test('Claude, full-screen programs and password prompts get the keys they had before', () => {
  for (const options of [{ modes: { sendFocusMode: true } }, { type: 'alternate' }, { modes: { bracketedPasteMode: false } }]) {
    const { state, press } = shell(options);
    press('ArrowLeft', alt);
    press('ArrowRight', alt);
    press('Backspace', alt);
    press('Backspace', meta);
    assert.equal(state.sent, '\x1bb\x1bf\x1b\x7f\x15');
  }
});
