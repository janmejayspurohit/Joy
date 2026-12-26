import type { Terminal } from '@xterm/xterm';

type Disposable = { dispose: () => void };
type Scrollable = {
  onScroll: (fn: () => void) => Disposable;
  getScrollDimensions?: () => { height: number };
  getScrollPosition: () => { scrollTop: number };
  setScrollPosition: (position: { scrollTop: number }) => void;
};
type Internals = { _core?: { _viewport?: { _scrollableElement?: Scrollable } } };

export const SETTLE_MS = 150;

// Mirrors xterm 6.0.0, which keeps 30% of a small wheel delta when a full-screen program takes the scroll.
const TRACKPAD_DELTA_PX = 50;
const TRACKPAD_DAMPING = 0.3;
const PIXEL_DELTA = 0;
const LINE_DELTA = 1;

export function matchTrackpadInPrograms(term: Terminal): void {
  let owed = 0;
  // xterm reports one step per wheel event however far it moved, which flattens a flick.
  function reportEachRow(event: WheelEvent): void {
    const screen = term.element?.querySelector<HTMLElement>('.xterm-screen');
    if (!screen) return;
    owed += event.deltaY / (screen.offsetHeight / term.rows);
    const rows = Math.trunc(owed);
    owed -= rows;
    const { clientX, clientY, altKey, ctrlKey } = event;
    const step = { deltaMode: LINE_DELTA, deltaY: Math.sign(rows), clientX, clientY, altKey, ctrlKey, bubbles: true, cancelable: true };
    for (let sent = 0; sent < Math.abs(rows); sent += 1) screen.dispatchEvent(new WheelEvent('wheel', step));
  }
  term.attachCustomWheelEventHandler(function adjust(event: WheelEvent): boolean {
    if (term.modes.mouseTrackingMode !== 'none' && event.deltaMode === PIXEL_DELTA && !event.shiftKey) {
      event.preventDefault();
      reportEachRow(event);
      return false;
    }
    const inProgram = term.modes.mouseTrackingMode !== 'none' || term.buffer.active.type === 'alternate';
    const sensitivity = inProgram && Math.abs(event.deltaY) < TRACKPAD_DELTA_PX ? 1 / TRACKPAD_DAMPING : 1;
    if (term.options.scrollSensitivity !== sensitivity) term.options.scrollSensitivity = sensitivity;
    return true;
  });
}

export function rowOffset(viewportY: number, rowPx: number, scrollTop: number): number {
  const offset = viewportY * rowPx - scrollTop;
  // xterm picks the nearest row, so a larger gap is a position it has not caught up with.
  return Math.abs(offset) <= rowPx / 2 ? offset : 0;
}

// xterm draws whole rows only; shifting its screen by the leftover pixels makes trackpad scrolling continuous.
export function smoothScroll(term: Terminal): () => void {
  // Private xterm API (6.0.0): without it scrolling stays row by row.
  const scrollable = (term as unknown as Internals)._core?._viewport?._scrollableElement;
  const screen = term.element?.querySelector<HTMLElement>('.xterm-screen');
  if (!scrollable || !screen) return function nothing(): void {};
  const style = screen.style;
  let settle: ReturnType<typeof setTimeout> | undefined;
  const rowPx = (): number => (scrollable.getScrollDimensions?.().height || screen.offsetHeight) / term.rows;

  function paint(px: number): void {
    const transform = px ? `translate3d(0, ${px}px, 0)` : '';
    if (style.transform !== transform) style.transform = transform;
  }

  function rest(): void {
    settle = undefined;
    const height = rowPx();
    const row = term.buffer.active.viewportY;
    if (!rowOffset(row, height, scrollable!.getScrollPosition().scrollTop)) {
      paint(0);
      return;
    }
    const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    style.transition = still ? '' : 'transform 120ms ease-out';
    scrollable!.setScrollPosition({ scrollTop: row * height });
    paint(0);
  }

  const scrolled = scrollable.onScroll(function follow(): void {
    clearTimeout(settle);
    settle = undefined;
    const height = rowPx();
    const { scrollTop } = scrollable.getScrollPosition();
    const fractional = height > 0 && Math.abs(Math.round(scrollTop / height) * height - scrollTop) > 0.000001;
    if (!fractional) { paint(0); return; }
    if (style.transition) style.transition = '';
    paint(rowOffset(term.buffer.active.viewportY, height, scrollTop));
    settle = setTimeout(rest, SETTLE_MS);
  });
  const rendered = term.onRender(function followRender(): void {
    if (settle === undefined) return;
    paint(rowOffset(term.buffer.active.viewportY, rowPx(), scrollable.getScrollPosition().scrollTop));
  });
  return function stop(): void {
    clearTimeout(settle);
    scrolled.dispose();
    rendered.dispose();
    if (style.transition) style.transition = '';
    paint(0);
  };
}
