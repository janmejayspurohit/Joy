import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { AppIcon } from '../../../core/settings.ts';
import type { UpdateState } from '../updates.ts';
import { afterDictation } from '../voice/afterDictation.ts';
import { UpdateEmblem } from './UpdateEmblem.tsx';
import './whatsNew.css';

// Time for the emblem to play its ending.
const SEEN_MS = 2700;

/** Ends an update someone asked for: a small pill says so, and then Joy restarts. */
export function UpdateFinish({ state, icon }: { state: UpdateState; icon: AppIcon }): ReactElement {
  const pill = useRef<HTMLDivElement>(null);
  const cancelWait = useRef<() => void>(undefined);
  useLayoutEffect(function show() { pill.current?.showPopover(); }, []);
  useEffect(function installInAMoment() {
    const timer = window.setTimeout(() => {
      cancelWait.current = afterDictation(() => void window.joyUpdates?.install());
    }, SEEN_MS);
    return function cancel(): void { window.clearTimeout(timer); cancelWait.current?.(); };
  }, []);
  return <div ref={pill} popover="manual" className="update-pill" data-icon={icon} role="status">
    <UpdateEmblem state={state} icon={icon} className="" />Restarting Joy…
  </div>;
}
