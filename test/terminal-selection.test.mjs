import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installProgramCopy, installTerminalSelectionCopy } from '../web/src/terminals/terminalSelection.ts';

test('a completed mouse selection copies once while unrelated selection changes leave the clipboard alone', () => {
  const screen = new EventTarget();
  const doc = new EventTarget();
  screen.ownerDocument = doc;
  doc.defaultView = new EventTarget();
  const copied = [];
  let range;
  let selected = '';
  const stop = installTerminalSelectionCopy({
    element: { querySelector: () => screen },
    getSelectionPosition: () => range,
    getSelection: () => selected,
  }, (text) => copied.push(text));

  function mouse(target, name) {
    const event = new Event(name);
    event.button = 0;
    target.dispatchEvent(event);
  }

  mouse(screen, 'mousedown');
  range = { start: { x: 1, y: 3 }, end: { x: 8, y: 3 } };
  selected = '  shell\n';
  assert.deepEqual(copied, []);
  mouse(doc, 'mouseup');
  assert.deepEqual(copied, ['  shell\n']);

  range = { start: { x: 2, y: 5 }, end: { x: 6, y: 5 } };
  selected = 'find';
  mouse(doc, 'mouseup');
  mouse(screen, 'mousedown');
  mouse(doc, 'mouseup');
  mouse(screen, 'mousedown');
  doc.defaultView.dispatchEvent(new Event('blur'));
  range = { start: { x: 1, y: 7 }, end: { x: 6, y: 8 } };
  mouse(doc, 'mouseup');
  stop();
  mouse(screen, 'mousedown');
  mouse(doc, 'mouseup');
  assert.deepEqual(copied, ['  shell\n']);
});

test('a program can copy text, but cannot read or clear the clipboard, and replayed output copies nothing', () => {
  const copied = [];
  let handle;
  let replaying = false;
  installProgramCopy({ parser: { registerOscHandler(code, fn) { assert.equal(code, 52); handle = fn; } } }, () => replaying, (text) => copied.push(text));
  const encoded = Buffer.from('café → npm run release\n').toString('base64');

  assert.equal(handle(`c;${encoded}`), true);
  assert.equal(handle(`;${encoded}`), true);
  assert.equal(handle('c;?'), true);
  assert.equal(handle('c;'), true);
  assert.equal(handle('c;not base64!'), true);
  replaying = true;
  assert.equal(handle(`c;${encoded}`), true);
  assert.deepEqual(copied, ['café → npm run release\n', 'café → npm run release\n']);
});
