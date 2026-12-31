import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { core, type PtyInfo, type TerminalColors } from '../client.ts';
import { TerminalVoice } from '../voice/TerminalVoice.tsx';
import type { Typeface } from '../fonts.ts';
import { adjacentPane, paneIds, paneLayout, placePanes, resizeSplit, swapPanes, type Pane, type SplitDivider } from './layout.ts';
import { PaneDivider } from './PaneDivider.tsx';
import { TermView } from './TermView.tsx';
import { TerminalStatus } from './TerminalStatus.tsx';
import { closeShortcutAction, readTerminalTabs, saveTerminalWorkspace } from './terminalSession.ts';
import { focusTerminal, getFocusedTerminal, intents, openTerminal, resolvePane, splitTerminal, subscribeFocus } from './terminalCommands.ts';
import './panes.css';

const arrowKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const TERMINAL_ZOOM_KEY = 'joy.terminalZoom';

type Props = { ptys: PtyInfo[]; typeface: Typeface; colors: TerminalColors; cwd: string; workspaceReady: boolean; restoring: boolean; isRestoringTerminal: (id: string) => boolean; listReady: boolean; listUnavailable: boolean };

export function Terminals({ ptys, typeface, colors, cwd, workspaceReady, restoring, isRestoringTerminal, listReady, listUnavailable }: Props): ReactElement {
  const wanted = useSyncExternalStore(subscribeFocus, getFocusedTerminal);
  const [savedTabs, setSavedTabs] = useState(() => readTerminalTabs(localStorage));
  const [zoomed, setZoomed] = useState(() => localStorage.getItem(TERMINAL_ZOOM_KEY) ?? undefined);
  const [dropTarget, setDropTarget] = useState<string>();
  const [closedLastPane, setClosedLastPane] = useState(false);
  const paneArea = useRef<HTMLDivElement>(null);
  const paneDrag = useRef<{ id: string; pointerId: number } | undefined>(undefined);
  const ids = useMemo(() => ptys.map((p) => p.id), [ptys]);
  const tabs = useMemo(() => placePanes(savedTabs, ids, intents), [savedTabs, ids]);
  const shownId = resolvePane(wanted, ids) ?? ids.at(-1);
  const shown = tabs.find((tab) => shownId !== undefined && paneIds(tab).includes(shownId));
  const { rects, dividers } = shown ? paneLayout(shown) : { rects: [], dividers: [] };
  const rectById = new Map(rects.map((r) => [r.id, r]));
  const split = rects.length > 1;
  const zoom = split && shownId === zoomed;
  const info = new Map(ptys.map((p) => [p.id, p]));
  const open = (): void => { openTerminal(cwd); };

  useEffect(function remember() {
    if (!workspaceReady || !listReady || restoring || (!ptys.length && !closedLastPane)) return;
    if (tabs !== savedTabs) setSavedTabs((current) => current === savedTabs ? tabs : current);
    saveTerminalWorkspace(localStorage, tabs, ptys, shownId);
    // A placed pane is no longer pending; a leftover intent would aim the next split at it after it closes.
    ids.forEach((id) => intents.delete(id));
  }, [closedLastPane, ids, listReady, ptys, restoring, savedTabs, shownId, tabs, workspaceReady]);
  useEffect(function trackPanes() {
    return core.onPty((message) => {
      if (message.ev === 'error' && message.id) intents.delete(message.id);
      if (message.ev === 'closed' && !core.snap.ptys.length) setClosedLastPane(true);
      if (message.ev !== 'opened') return;
      setClosedLastPane(false);
      const term = message.term;
      if (workspaceReady && !restoring && term && !isRestoringTerminal(term.id)) focusTerminal(term.id);
    });
  }, [isRestoringTerminal, restoring, workspaceReady]);
  useEffect(function rememberZoom() {
    if (!workspaceReady || !listReady || restoring || (!ptys.length && !closedLastPane)) return;
    if (zoom && zoomed !== undefined) {
      localStorage.setItem(TERMINAL_ZOOM_KEY, zoomed);
      return;
    }
    if (zoomed !== undefined) setZoomed(undefined);
    localStorage.removeItem(TERMINAL_ZOOM_KEY);
  }, [closedLastPane, listReady, ptys.length, restoring, workspaceReady, zoom, zoomed]);

  const close = (closing: string[]): void => {
    if (shownId && closing.includes(shownId)) focusTerminal(rects.map((r) => r.id).filter((id) => !closing.includes(id)).at(-1));
    closing.forEach((id) => core.send({ t: 'pty', op: 'close', id }));
  };
  const listed = listReady && !restoring;
  const shortcut = useRef({ close, ids, shownId, listed });
  shortcut.current = { close, ids, shownId, listed };
  useEffect(function closeShortcuts() {
    if (!workspaceReady) return undefined;
    return window.joy?.onTerminalClose?.(function closeFromMenu(scope) {
      const action = closeShortcutAction(scope, shortcut.current);
      if (action === 'quit') window.joy?.quit?.();
      else shortcut.current.close(action.close);
    });
  }, [workspaceReady]);

  function selectTab(id: string): void {
    setZoomed(undefined);
    focusTerminal(id);
  }

  function toggleZoom(): void {
    if (split) setZoomed(zoom ? undefined : shownId);
  }

  function zoomShortcut(event: KeyboardEvent<HTMLDivElement>): void {
    if (!split || event.defaultPrevented || event.nativeEvent.isComposing || event.key !== 'Enter'
      || !event.metaKey || !event.altKey || event.shiftKey || event.ctrlKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) toggleZoom();
  }

  function updateShown(update: (tab: Pane) => Pane): void {
    setSavedTabs((current) => {
      const placed = placePanes(current, ids, intents);
      return placed.map((tab) => shownId && paneIds(tab).includes(shownId) ? update(tab) : tab);
    });
  }

  function resize(divider: SplitDivider, position: number, pixels: number): void {
    updateShown((tab) => resizeSplit(tab, divider.path, divider.index, position, pixels));
  }

  function startPaneDrag(event: PointerEvent<HTMLButtonElement>, id: string): void {
    if (event.button !== 0 || paneDrag.current) return;
    paneDrag.current = { id, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  }

  function paneAt(event: PointerEvent<HTMLButtonElement>, id: string): string | undefined {
    const pane = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.term-pane');
    const target = pane?.dataset.paneId;
    return pane && paneArea.current?.contains(pane) && target !== id ? target : undefined;
  }

  function movePaneDrag(event: PointerEvent<HTMLButtonElement>): void {
    const drag = paneDrag.current;
    if (drag?.pointerId === event.pointerId) setDropTarget(paneAt(event, drag.id));
  }

  function stopPaneDrag(event: PointerEvent<HTMLButtonElement>): void {
    const drag = paneDrag.current;
    if (drag?.pointerId !== event.pointerId) return;
    const target = event.type === 'pointerup' ? paneAt(event, drag.id) : undefined;
    paneDrag.current = undefined;
    setDropTarget(undefined);
    if (!target) return;
    updateShown((tab) => swapPanes(tab, drag.id, target));
    focusTerminal(drag.id);
  }

  // A pane shows its handle while the mouse is near it or on a line beside the pane.
  function wakeHandles(event: PointerEvent<HTMLDivElement>): void {
    if (event.buttons) return;
    const line = event.target instanceof Element ? event.target.closest('.term-split-divider')?.getBoundingClientRect() : undefined;
    event.currentTarget.querySelectorAll('.term-pane').forEach((pane) => {
      const { left, right, top, bottom, width } = pane.getBoundingClientRect();
      const near = line ? left < line.right && right > line.left && top < line.bottom && bottom > line.top
        : Math.abs(event.clientX - left - width / 2) <= 70 && event.clientY >= top && event.clientY <= top + 40;
      pane.toggleAttribute('data-handle-awake', event.type !== 'pointerleave' && near);
    });
  }

  function moveWithArrow(event: KeyboardEvent<HTMLButtonElement>, id: string): void {
    if (!arrowKeys.includes(event.key)) return;
    event.preventDefault();
    const target = adjacentPane(rects, id, event.key);
    if (target) updateShown((tab) => swapPanes(tab, id, target));
  }

  const readMetrics = window.joy?.terminalMetrics;
  const settling = !workspaceReady || !listReady || restoring;
  let connectingLabel = listReady ? 'Restoring terminals…' : 'Connecting terminals…';
  if (listUnavailable) connectingLabel = 'Terminals could not reconnect.';
  return (
    <div className="terms" data-status-bar={readMetrics ? '' : undefined} aria-busy={settling && !listUnavailable} onKeyDownCapture={zoomShortcut}>
      {readMetrics && <TerminalStatus read={readMetrics} />}
      {workspaceReady && <div className="term-tabs" role="tablist">
        {tabs.map((tab) => {
          const members = paneIds(tab);
          const first = info.get(members[0]);
          if (!first) return null;
          const name = `${label(first)}${members.length > 1 ? ` +${members.length - 1}` : ''}`;
          return (
            <span key={members[0]} className={`term-tab ${tab === shown ? 'active' : ''}`}>
              <button type="button" role="tab" aria-selected={tab === shown} onClick={() => selectTab(members[0])}>{name}</button>
              <button type="button" className="x" aria-label={`Close ${name}`} onClick={() => close(members)}>×</button>
            </span>
          );
        })}
        <button type="button" className="term-new" onClick={open}>+ Terminal</button>
        <button type="button" className="term-new" title="Split right (⌘D)" disabled={!ptys.length} onClick={() => splitTerminal('row', ptys, cwd)}>Split right</button>
        <button type="button" className="term-new" title="Split down (⇧⌘D)" disabled={!ptys.length} onClick={() => splitTerminal('column', ptys, cwd)}>Split down</button>
        {split && <button type="button" className="term-new" title="Zoom pane (⌥⌘↩)" aria-pressed={zoom} onClick={toggleZoom}>{zoom ? 'Restore splits' : 'Zoom pane'}</button>}
      </div>}
      <div className="term-panes" ref={paneArea} onPointerMove={split ? wakeHandles : undefined} onPointerLeave={split ? wakeHandles : undefined}>
        {(!workspaceReady || !rects.length) && (
          settling
            ? (
              <div className="term-reconnect" data-pending={listUnavailable ? undefined : ''}>
                <span role="status">{connectingLabel}</span>
                {listUnavailable && <button type="button" className="tiny" onClick={() => core.retryPtyList()}>Retry</button>}
              </div>
            )
            : <div className="term-empty"><button type="button" onClick={open}>Open a terminal</button></div>
        )}
        {workspaceReady && ptys.map((p) => {
          const rect = rectById.get(p.id);
          if (!rect) return null;
          const focused = p.id === shownId;
          // Keep the other panes mounted at their original size while zoomed.
          const r = zoom && focused ? { ...rect, x: 0, y: 0, w: 1, h: 1 } : rect;
          const hidden = zoom && !focused;
          const atRightEdge = r.x + r.w >= 1 - Number.EPSILON;
          return (
            <section key={p.id} className="term-pane" data-pane-id={p.id} data-pane-target={dropTarget === p.id ? '' : undefined} data-pane-hidden={hidden ? '' : undefined} inert={hidden}
              data-right-edge={atRightEdge ? '' : undefined} style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} aria-label={label(p)}
              onFocus={() => focusTerminal(p.id)} onPointerDown={() => focusTerminal(p.id)}>
              {split && !zoom && <button type="button" className="term-pane-handle" draggable={false} title="Drag to swap panes or use the arrow keys"
                onFocus={(e) => e.stopPropagation()} onPointerDown={(e) => startPaneDrag(e, p.id)} onPointerMove={movePaneDrag} onPointerUp={stopPaneDrag} onPointerCancel={stopPaneDrag}
                onLostPointerCapture={stopPaneDrag} onKeyDown={(e) => moveWithArrow(e, p.id)}>
                <span className="term-pane-handle-mark" aria-hidden="true" /><span className="sr-only">Move pane: {label(p)}</span>
              </button>}
              <TermView id={p.id} typeface={typeface} colors={colors} focused={focused} listUnavailable={listUnavailable} />
            </section>
          );
        })}
        {workspaceReady && !zoom && dividers.map((divider) => <PaneDivider key={`${divider.path.join('.')}:${divider.index}`} divider={divider} onResize={resize} />)}
      </div>
      <TerminalVoice focusedId={shownId} />
    </div>
  );
}

function label(p: PtyInfo): string {
  const exit = p.exit === undefined ? '' : ` (exit ${p.exit})`;
  return `${p.title}${exit}`;
}
