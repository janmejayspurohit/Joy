import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTerminalDictationTarget, registerTerminalDictationTarget, terminalSpaceTaps } from '../web/src/terminals/terminalDictation.ts';

function setup() {
  const s = { typed: '', dictations: 0 };
  function target() {
    const textarea = Object.assign(new EventTarget(), { isConnected: true });
    registerTerminalDictationTarget({ textarea, options: {}, input: (data) => { s.typed += data; }, paste() {} }, () => true);
    return getTerminalDictationTarget(textarea);
  }
  const taps = terminalSpaceTaps(() => { s.dictations += 1; });
  // The terminal types a space itself unless the event was prevented.
  function space(at, to, repeat = false) {
    let prevented = false;
    taps.handle({ timeStamp: at, repeat, preventDefault() { prevented = true; }, stopPropagation() {} }, to);
    if (!prevented) s.typed += ' ';
  }
  return Object.assign(s, { target, taps, space });
}

test('a space is typed at once, and a second one soon after takes it back and starts dictation', () => {
  const s = setup();
  const target = s.target();
  s.space(0, target);
  assert.deepEqual([s.typed, s.dictations], [' ', 0]);
  s.space(200, target);
  assert.deepEqual([s.typed, s.dictations], [' \x7f', 1]);
  s.space(300, target);
  assert.deepEqual([s.typed, s.dictations], [' \x7f ', 1], 'a third space is typed');
});

test('slow, interrupted, held or split spaces are only typed', () => {
  const s = setup();
  const [one, other] = [s.target(), s.target()];
  s.space(0, one);
  s.space(201, one);
  s.taps.reset();
  s.space(300, one);
  s.space(310, other);
  s.space(320, other, true);
  s.space(330, other);
  assert.deepEqual([s.typed, s.dictations], [' '.repeat(6), 0]);
});
