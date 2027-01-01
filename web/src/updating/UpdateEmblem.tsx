import { useLayoutEffect, useRef, type ReactElement } from 'react';
import type { AppIcon } from '../../../core/settings.ts';
import type { UpdateState } from '../updates.ts';
import { REDUCED_MOTION } from '../voice/dictation.ts';
import { EMBLEMS } from './emblems.ts';
import { ENDINGS } from './useRestart.ts';

// A fast download still takes this long to fill the picture.
const FULL_SECONDS = 1.6;
// How fast the turn gets to its new speed.
const SPIN_PER_SECOND = 4;

/** The app icon as a living picture. It fills with the download and turns faster while Joy works. */
export function UpdateEmblem({ state, icon }: { state: UpdateState; icon: AppIcon }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  latest.current = state;

  useLayoutEffect(function animate() {
    if (!canvas.current) return undefined;
    const draw = EMBLEMS[icon].prepare(canvas.current);
    const still = window.matchMedia(REDUCED_MOTION).matches;
    let [seconds, part, rush, finish, gone, before] = [2, latest.current.status === 'downloading' ? 0 : 1, 0, 0, 0, performance.now()];
    let frame = 0;
    function next(now: number): void {
      const step = still ? 0 : Math.min(0.05, (now - before) / 1000);
      before = now;
      const { status, asked, leaving, percent = 100 } = latest.current;
      const target = status === 'downloading' ? percent / 100 : 1;
      const filled = still || part > target ? target : Math.min(target, part + step / FULL_SECONDS);
      const speed = status === 'checking' ? 1 : status === 'downloading' ? filled ** 2 : 0;
      part = filled;
      seconds += step;
      rush += (speed - rush) * Math.min(1, step * SPIN_PER_SECOND);
      // Both start again when an update fails at the end.
      finish = asked && part === 1 && (status === 'ready' || status === 'installing') ? finish + step : 0;
      gone = leaving ? Math.min(1, still ? 1 : gone + step / ENDINGS[icon].leave) : 0;
      draw({ seconds, step, part, rush, finish, leaving: gone });
      frame = requestAnimationFrame(next);
    }
    next(performance.now());
    return function stop(): void { cancelAnimationFrame(frame); };
  }, [icon]);

  return <canvas key={icon} ref={canvas} className="update-emblem" aria-hidden="true" />;
}
