import { useId, useRef, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import type { SplitDivider } from './layout.ts';

type Props = { divider: SplitDivider; onResize: (divider: SplitDivider, position: number, pixels: number) => void };

export function PaneDivider({ divider, onResize }: Props): ReactElement {
  const { dir, origin, span, at, start, end } = divider;
  const row = dir === 'row';
  const description = useId();
  const drag = useRef<{ pointerId: number; offset: number } | undefined>(undefined);
  const now = (at - origin) / span;

  function measure(target: HTMLElement): DOMRect | undefined {
    return target.parentElement?.getBoundingClientRect();
  }

  function startDrag(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || drag.current) return;
    const box = measure(event.currentTarget);
    if (!box) return;
    const distance = row ? event.clientX - box.left : event.clientY - box.top;
    const pixels = row ? box.width : box.height;
    drag.current = { pointerId: event.pointerId, offset: distance - at * pixels };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function move(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId !== event.pointerId) return;
    const box = measure(event.currentTarget);
    if (!box) return;
    const distance = row ? event.clientX - box.left : event.clientY - box.top;
    const pixels = row ? box.width : box.height;
    const group = pixels * span;
    onResize(divider, (distance - drag.current.offset - origin * pixels) / group, group);
  }

  function stop(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId === event.pointerId) drag.current = undefined;
  }

  function nudge(event: KeyboardEvent<HTMLDivElement>): void {
    const backward = row ? 'ArrowLeft' : 'ArrowUp';
    const forward = row ? 'ArrowRight' : 'ArrowDown';
    if (event.key !== forward && event.key !== backward) return;
    const box = measure(event.currentTarget);
    if (!box) return;
    event.preventDefault();
    onResize(divider, now + (event.key === forward ? 0.05 : -0.05), (row ? box.width : box.height) * span);
  }

  return (
    <div
      className="term-split-divider"
      data-direction={dir}
      role="separator"
      tabIndex={0}
      aria-labelledby={description}
      aria-orientation={row ? 'vertical' : 'horizontal'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(now * 100)}
      style={row ? { left: `${at * 100}%`, top: `${start * 100}%`, height: `${(end - start) * 100}%` }
        : { top: `${at * 100}%`, left: `${start * 100}%`, width: `${(end - start) * 100}%` }}
      onPointerDown={startDrag}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={nudge}
    >
      <span id={description} className="sr-only">Resize split panes</span>
    </div>
  );
}
