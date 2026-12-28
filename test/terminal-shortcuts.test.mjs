import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installTerminalShortcuts } from '../web/src/terminals/shortcuts.ts';

test('Command+Delete clears a line at a time for as long as it is held', () => {
  const inputs = [];
  let handle;
  installTerminalShortcuts({ buffer: { active: { type: 'alternate' } }, attachCustomKeyEventHandler(fn) { handle = fn; }, input(...args) { inputs.push(args); } });
  let prevented = 0;
  const event = { type: 'keydown', metaKey: true, preventDefault() { prevented += 1; } };
  assert.equal(handle({ ...event, key: 'Backspace' }), false);
  assert.equal(handle({ ...event, key: 'Delete' }), false);
  assert.equal(handle({ ...event, key: 'Backspace', repeat: true }), false);
  assert.equal(handle({ ...event, key: 'Backspace', type: 'keyup' }), true);
  assert.equal(handle({ ...event, key: 'Backspace', metaKey: false }), true);
  assert.equal(handle({ ...event, key: 'Backspace', altKey: true }), true);
  assert.equal(handle({ ...event, key: 'Backspace', ctrlKey: true }), true);
  assert.equal(handle({ ...event, key: 'Backspace', altKey: true, shiftKey: true }), true);
  assert.equal(handle({ ...event, key: 'Backspace', isComposing: true }), true);
  assert.equal(prevented, 3);
  assert.deepEqual(inputs, [['\x15', true], ['\x15', true], ['\x15', true]]);
});

test('Command+Shift+Delete clears the whole input once, in groups Claude reads as keys, until another key is pressed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const inputs = [];
  let handle;
  installTerminalShortcuts({ attachCustomKeyEventHandler(fn) { handle = fn; }, input(...args) { inputs.push(args); }, buffer: { active: { type: 'normal' } } });
  const clear = { type: 'keydown', key: 'Backspace', metaKey: true, shiftKey: true, preventDefault() {} };

  assert.equal(handle(clear), false);
  assert.deepEqual(inputs, [['\x15'.repeat(50), true]]);
  t.mock.timers.tick(16);
  assert.deepEqual(inputs.at(-1), ['\x0b'.repeat(50), true]);
  assert.equal(handle({ ...clear, repeat: true }), false);
  for (let i = 0; i < 40; i += 1) t.mock.timers.tick(16);
  assert.equal(inputs.length, 21);

  assert.equal(handle({ ...clear, key: 'Delete' }), false);
  assert.equal(handle({ type: 'keydown', key: 'a' }), true);
  t.mock.timers.tick(1000);
  assert.equal(inputs.length, 22);
});

test('Shift+Enter sends a modified Return so the program can insert a newline', () => {
  const inputs = [];
  let handle;
  installTerminalShortcuts({ attachCustomKeyEventHandler(fn) { handle = fn; }, input(...args) { inputs.push(args); } });
  let prevented = 0;
  const event = { type: 'keydown', key: 'Enter', shiftKey: true, preventDefault() { prevented += 1; } };

  assert.equal(handle(event), false);
  assert.equal(handle({ ...event, repeat: true }), false);
  assert.equal(handle({ ...event, type: 'keyup' }), true);
  assert.equal(handle({ ...event, shiftKey: false }), true);
  assert.equal(handle({ ...event, altKey: true }), true);
  assert.equal(handle({ ...event, ctrlKey: true }), true);
  assert.equal(handle({ ...event, metaKey: true }), true);
  assert.equal(handle({ ...event, isComposing: true }), true);
  assert.equal(prevented, 2);
  assert.deepEqual(inputs, [['\x1b\r', true]]);
});

test('Command+Left and Command+Right move to the start and end of the current terminal line', () => {
  const inputs = [];
  const active = { type: 'normal' };
  let handle;
  installTerminalShortcuts({ buffer: { active }, attachCustomKeyEventHandler(fn) { handle = fn; }, input(...args) { inputs.push(args); } });
  let prevented = 0;
  const left = { type: 'keydown', key: 'ArrowLeft', metaKey: true, preventDefault() { prevented += 1; } };

  assert.equal(handle(left), false);
  assert.equal(handle({ ...left, key: 'ArrowRight' }), false);
  assert.equal(handle({ ...left, repeat: true }), false);
  assert.equal(handle({ ...left, type: 'keyup' }), true);
  assert.equal(handle({ ...left, metaKey: false }), true);
  assert.equal(handle({ ...left, shiftKey: true }), true);
  assert.equal(handle({ ...left, altKey: true }), true);
  assert.equal(handle({ ...left, ctrlKey: true }), true);
  assert.equal(handle({ ...left, isComposing: true }), true);
  assert.equal(handle({ ...left, key: 'ArrowUp' }), true);
  active.type = 'alternate';
  assert.equal(handle(left), false);
  assert.equal(handle({ ...left, key: 'ArrowRight' }), false);
  assert.equal(prevented, 5);
  assert.deepEqual(inputs, [['\x01', true], ['\x05', true], ['\x1b[H', true], ['\x1b[F', true]]);
});

test('Option edits by word and leaves macOS character entry and other modifiers alone', () => {
  const inputs = [];
  let handle;
  installTerminalShortcuts({ buffer: { active: { type: 'alternate' } }, attachCustomKeyEventHandler(fn) { handle = fn; }, input(...args) { inputs.push(args); } });
  let prevented = 0;
  const event = { type: 'keydown', altKey: true, preventDefault() { prevented += 1; } };

  assert.equal(handle({ ...event, key: 'ArrowLeft' }), false);
  assert.equal(handle({ ...event, key: 'ArrowRight', repeat: true }), false);
  assert.equal(handle({ ...event, key: 'Backspace' }), false);
  assert.equal(handle({ ...event, key: 'Delete' }), false);
  assert.equal(handle({ ...event, key: 'Dead' }), true);
  assert.equal(handle({ ...event, key: 'Enter' }), true);
  assert.equal(handle({ ...event, key: 'ArrowLeft', shiftKey: true }), true);
  assert.equal(handle({ ...event, key: 'ArrowLeft', metaKey: true }), true);
  assert.equal(handle({ ...event, key: 'ArrowLeft', ctrlKey: true }), true);
  assert.equal(handle({ ...event, key: 'ArrowLeft', isComposing: true }), true);
  assert.equal(handle({ ...event, key: 'ArrowLeft', type: 'keyup' }), true);
  assert.equal(prevented, 4);
  assert.deepEqual(inputs, [['\x1bb', true], ['\x1bf', true], ['\x1b\x7f', true], ['\x1bd', true]]);
});

test('Control+C copies selected terminal text and forwards the interrupt when there is no selection', () => {
  const copied = [];
  let selection = 'first line\n  second line ';
  let handle;
  installTerminalShortcuts({
    attachCustomKeyEventHandler(fn) { handle = fn; },
    getSelection() { return selection; },
    input() { assert.fail('Copy should not write input to the terminal'); },
  }, (text) => copied.push(text));
  let prevented = 0;
  const event = { type: 'keydown', key: 'c', ctrlKey: true, preventDefault() { prevented += 1; } };

  assert.equal(handle(event), false);
  assert.equal(handle({ ...event, repeat: true }), false);
  assert.equal(handle({ ...event, ctrlKey: false, metaKey: true }), true);
  assert.equal(handle({ ...event, shiftKey: true }), true);
  selection = '';
  assert.equal(handle(event), true);
  assert.equal(prevented, 2);
  assert.deepEqual(copied, ['first line\n  second line ']);
});
