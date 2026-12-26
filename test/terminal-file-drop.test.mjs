import assert from 'node:assert/strict';
import { test } from 'node:test';
import { droppedFilePastes } from '../web/src/terminals/fileDrop.ts';

test('each dropped file becomes a separate shell-safe paste with argument spacing', () => {
  assert.deepEqual(droppedFilePastes(['/tmp/frame.png', "/tmp/Pat's capture $(draft).png", '/tmp/café.png']), [
    '/tmp/frame.png',
    " '/tmp/Pat'\\''s capture $(draft).png'",
    " '/tmp/café.png'",
  ]);
});

test('drops without local paths or containing terminal control characters are ignored', () => {
  assert.deepEqual(droppedFilePastes(['', 'https://example.test/image.png', '/tmp/a\r\nb.png', '/tmp/a\x1bb.png', '/tmp/a\tb.png', '/tmp/valid.png']), [
    '/tmp/valid.png',
  ]);
});
