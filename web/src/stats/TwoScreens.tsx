import { useEffect, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import { Clipboard } from './Clipboard.tsx';
import { StatsPanel } from './StatsPanel.tsx';
import './twoScreens.css';

const SCREENS = ['This Mac', 'Clipboard'];
const DRAG_STARTS_PX = 4;
const DRAG_TURNS_PX = 40;

/** The tiles and the clipboard beside each other. Two fingers, the mouse, the dots or the arrow keys change the screen. */
export function TwoScreens(): ReactElement {
  const pager = useRef<HTMLDivElement>(null);
  const grabbed = useRef<{ x: number; screen: number; moves: boolean }>(undefined);
  const [screen, setScreen] = useState(0);

  function turnTo(next: number): void {
    const { current } = pager;
    current?.scrollTo({ left: Math.max(0, Math.min(SCREENS.length - 1, next)) * current.clientWidth, behavior: 'smooth' });
  }
  useEffect(function turnWithKeys() {
    function press({ key, target }: KeyboardEvent): void {
      if (target instanceof HTMLInputElement) return;
      if (key === 'ArrowRight') turnTo(1);
      if (key === 'ArrowLeft') turnTo(0);
    }
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);

  function grab(event: PointerEvent<HTMLDivElement>): void {
    const target = event.target as Element;
    // The list itself is only under the pointer at its scroll bar.
    if (event.pointerType === 'mouse' && event.button === 0 && !target.closest('button, label') && !target.matches('ul')) grabbed.current = { x: event.clientX, screen, moves: false };
  }
  function drag({ currentTarget, clientX, pointerId }: PointerEvent<HTMLDivElement>): void {
    const from = grabbed.current;
    if (!from || (!from.moves && Math.abs(clientX - from.x) < DRAG_STARTS_PX)) return;
    from.moves = true;
    currentTarget.setPointerCapture(pointerId);
    currentTarget.dataset.drags = '';
    currentTarget.scrollLeft = from.screen * currentTarget.clientWidth + from.x - clientX;
  }
  function letGo({ clientX }: PointerEvent): void {
    const from = grabbed.current;
    grabbed.current = undefined;
    if (!from?.moves) return;
    const moved = from.x - clientX;
    turnTo(from.screen + (Math.abs(moved) > DRAG_TURNS_PX ? Math.sign(moved) : 0));
  }

  return (
    <div className="two-screens">
      <div ref={pager} onPointerDown={grab} onPointerMove={drag} onPointerUp={letGo} onPointerCancel={letGo}
        onScroll={({ currentTarget }) => setScreen(Math.round(currentTarget.scrollLeft / currentTarget.clientWidth))}
        onScrollEnd={({ currentTarget }) => { if (!grabbed.current) delete currentTarget.dataset.drags; }}>
        <StatsPanel /><Clipboard />
      </div>
      <nav>{SCREENS.map((name, i) => <button key={name} type="button" title={name} aria-label={name} aria-current={screen === i || undefined} onClick={() => turnTo(i)} />)}</nav>
    </div>
  );
}
