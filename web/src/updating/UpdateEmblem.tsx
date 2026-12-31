import { useLayoutEffect, useRef, type ReactElement } from 'react';
import type { AppIcon } from '../../../core/settings.ts';
import type { UpdateState } from '../updates.ts';
import { REDUCED_MOTION } from '../voice/dictation.ts';
import { clamp } from './emblem.ts';
import { EMBLEMS } from './emblems.ts';

// A fast download still takes this long to fill the picture.
const FULL_SECONDS = 1.6;
// How fast the turn gets to its new speed.
const SPIN_PER_SECOND = 4;

/** The app icon as a living picture. It fills with the download and turns faster while Joy works. `finished` is how many seconds of its ending have played already when it starts to grow over the window. */
export function UpdateEmblem({ state, icon, finished = 0, className = 'update-emblem' }: { state: UpdateState; icon: AppIcon; finished?: number; className?: string }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  latest.current = state;

  // Drawn before the window shows it, so the growing picture takes over without an empty frame.
  useLayoutEffect(function animate() {
    if (!canvas.current) return undefined;
    const { prepare, ending } = EMBLEMS[icon];
    const draw = prepare(canvas.current);
    const still = window.matchMedia(REDUCED_MOTION).matches;
    let [seconds, part, rush, finish, before] = [2, latest.current.status === 'downloading' ? 0 : 1, 0, finished, performance.now()];
    let frame = 0;
    function next(now: number): void {
      const step = still ? 0 : Math.min(0.05, (now - before) / 1000);
      before = now;
      const { status, asked, percent = 100 } = latest.current;
      const target = status === 'downloading' ? percent / 100 : 1;
      const filled = still || part > target ? target : Math.min(target, part + step / FULL_SECONDS);
      const speed = status === 'checking' ? 1 : status === 'downloading' ? filled ** 2 : 0;
      part = filled;
      seconds += step;
      rush += (speed - rush) * Math.min(1, step * SPIN_PER_SECOND);
      if (asked && part === 1 && (status === 'ready' || status === 'installing')) finish += step;
      draw({ seconds, step, part, rush, finish, leaving: finished && clamp((finish - finished) / ending.grow) });
      frame = requestAnimationFrame(next);
    }
    next(performance.now());
    return function stop(): void { cancelAnimationFrame(frame); };
  }, [icon]);

  return <canvas key={icon} ref={canvas} className={className} aria-hidden="true" />;
}
