import { test } from 'node:test';
import assert from 'node:assert/strict';

const { autoSendText } = await import('../web/src/voice/autoSend.ts');
const end = { initial: 'Typed', latest: 'Typed and spoken', discard: false, failed: false };

test('a finished dictation sends the typed and spoken text', function sends() {
  assert.equal(autoSendText(end), 'Typed and spoken');
});

test('nothing is sent without new speech, after an error, or after a discard', function holds() {
  assert.equal(autoSendText({ ...end, latest: 'Typed' }), undefined);
  assert.equal(autoSendText({ ...end, failed: true }), undefined);
  assert.equal(autoSendText({ ...end, discard: true }), undefined);
});
