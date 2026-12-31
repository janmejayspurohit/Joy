import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import type { AppIcon } from '../../../core/settings.ts';
import type { UpdateState } from '../updates.ts';
import { afterDictation } from '../voice/afterDictation.ts';
import { REDUCED_MOTION } from '../voice/dictation.ts';
import { EMBLEM_HEIGHT, EMBLEM_WIDTH, GROW_SECONDS } from './emblem.ts';
import { UpdateEmblem } from './UpdateEmblem.tsx';
import { useModal } from './useModal.ts';
import './updateFinish.css';

// Time to see the full picture and the check mark first.
const SEEN_MS = 1700;
const PAST_THE_EDGES = 2.6;

// The picture leaves from where it is on screen, or from the gear when Settings is closed.
function startingPlace(): { x: number; y: number; width: number } {
  const from = document.querySelector('.update-emblem') ?? document.querySelector('.settings-button');
  const { left, top, width, height } = from?.getBoundingClientRect() ?? new DOMRect(innerWidth / 2, innerHeight / 2, 40, 40);
  return { x: left + width / 2, y: top + height / 2, width };
}

function Grow({ state, icon }: { state: UpdateState; icon: AppIcon }): ReactElement {
  const dialog = useModal();
  const [{ x, y, width }] = useState(startingPlace);
  // Set before the first paint, or the picture shows at the top left for a moment.
  useLayoutEffect(function growThenInstall() {
    const still = window.matchMedia(REDUCED_MOTION).matches;
    const picture = dialog.current?.firstElementChild;
    const place = (centerX: number, centerY: number, scale: number): string =>
      `translate(${centerX - EMBLEM_WIDTH / 2}px, ${centerY - EMBLEM_HEIGHT / 2}px) scale(${scale})`;
    const from = place(x, y, width / EMBLEM_WIDTH);
    const to = place(innerWidth / 2, innerHeight / 2, PAST_THE_EDGES * Math.max(innerWidth / EMBLEM_WIDTH, innerHeight / EMBLEM_HEIGHT));
    const growth = picture?.animate(
      [{ transform: from, opacity: 1 }, { transform: still ? from : to, opacity: 0 }],
      { duration: still ? 0 : GROW_SECONDS * 1000, easing: 'cubic-bezier(0.45, 0, 0.8, 0.4)', fill: 'both' },
    );
    void growth?.finished.then(() => window.joyUpdates?.install(), () => undefined);
    return function cancel(): void { growth?.cancel(); };
  }, []);
  return <dialog ref={dialog} className="update-finish" aria-label="Restarting Joy" onCancel={(event) => event.preventDefault()}>
    <UpdateEmblem state={state} icon={icon} finished={SEEN_MS / 1000} className="update-finish-emblem" />
  </dialog>;
}

/** Ends an update someone asked for: the picture grows over the window, and Joy restarts behind it. */
export function UpdateFinish({ state, icon }: { state: UpdateState; icon: AppIcon }): ReactElement | null {
  const [growing, setGrowing] = useState(false);
  const cancelWait = useRef<() => void>(undefined);
  useEffect(function waitForItsMoment() {
    const timer = window.setTimeout(() => { cancelWait.current = afterDictation(() => setGrowing(true)); }, SEEN_MS);
    return function cancel(): void { window.clearTimeout(timer); cancelWait.current?.(); };
  }, []);
  return growing ? <Grow state={state} icon={icon} /> : null;
}
