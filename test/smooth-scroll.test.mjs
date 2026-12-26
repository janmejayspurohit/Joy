import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { matchTrackpadInPrograms, rowOffset, smoothScroll, SETTLE_MS } from '../web/src/terminals/smoothScroll.ts';

function fakeTerminal() {
  const screen = { offsetHeight: 150, style: { transform: '', transition: '' } };
  const listeners = [];
  const state = { scrollTop: 1500, viewportY: 100 };
  const scrollable = {
    onScroll(fn) { listeners.push(fn); return { dispose() { listeners.splice(listeners.indexOf(fn), 1); } }; },
    getScrollPosition: () => ({ scrollTop: state.scrollTop }),
    setScrollPosition(next) { state.scrollTop = next.scrollTop; listeners.forEach((fn) => fn()); },
  };
  const term = {
    rows: 10,
    buffer: { active: { get viewportY() { return state.viewportY; } } },
    element: { querySelector: () => screen },
    onRender: () => ({ dispose() {} }),
    _core: { _viewport: { _scrollableElement: scrollable } },
  };
  return { term, screen, state, scrollable, listeners };
}

test('rowOffset keeps sub-row leftovers and ignores a stale position', () => {
  assert.equal(rowOffset(100, 15, 1496), 4);
  assert.equal(rowOffset(100, 15, 1505), -5);
  assert.equal(rowOffset(100, 15, 1600), 0);
});

test('a scroll between rows shifts the screen, then settles on the row', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { term, screen, state, scrollable } = fakeTerminal();
  smoothScroll(term);
  scrollable.setScrollPosition({ scrollTop: 1495 });
  assert.equal(screen.style.transform, 'translate3d(0, 5px, 0)');
  t.mock.timers.tick(SETTLE_MS);
  assert.equal(state.scrollTop, 1500);
  assert.equal(screen.style.transform, '');
  assert.match(screen.style.transition, /transform/);
});

test('stopping removes the listener and a missing xterm internal does nothing', () => {
  const { term, listeners } = fakeTerminal();
  smoothScroll(term)();
  assert.equal(listeners.length, 0);
  const bare = mock.fn(() => null);
  assert.doesNotThrow(() => smoothScroll({ element: { querySelector: bare } })());
});

test('trackpad travel is undamped only while a program takes the scroll', () => {
  let handler;
  const term = {
    modes: { mouseTrackingMode: 'none' },
    buffer: { active: { type: 'normal' } },
    options: { scrollSensitivity: 1 },
    attachCustomWheelEventHandler(fn) { handler = fn; },
  };
  matchTrackpadInPrograms(term);
  const sensitivity = (deltaY) => { assert.equal(handler({ deltaY }), true); return term.options.scrollSensitivity; };
  assert.equal(sensitivity(4), 1);
  term.modes.mouseTrackingMode = 'vt200';
  assert.equal(sensitivity(4), 1 / 0.3);
  assert.equal(sensitivity(-120), 1);
  term.modes.mouseTrackingMode = 'none';
  term.buffer.active.type = 'alternate';
  assert.equal(sensitivity(-4), 1 / 0.3);
});

test('a flick in a mouse-reporting program sends one step per row travelled', (t) => {
  globalThis.WheelEvent = class { constructor(type, init) { Object.assign(this, { type }, init); } };
  t.after(() => { delete globalThis.WheelEvent; });
  let handler;
  const sent = [];
  const term = {
    rows: 10,
    modes: { mouseTrackingMode: 'any' },
    element: { querySelector: () => ({ offsetHeight: 150, dispatchEvent: (event) => sent.push(event.deltaY) }) },
    attachCustomWheelEventHandler(fn) { handler = fn; },
  };
  matchTrackpadInPrograms(term);
  const wheel = (deltaY) => handler({ deltaY, deltaMode: 0, preventDefault() {} });
  assert.equal(wheel(-50), false);
  assert.deepEqual(sent, [-1, -1, -1]);
  wheel(-10);
  assert.equal(sent.length, 4);
});
