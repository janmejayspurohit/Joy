import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import type { AppIcon } from '../../../core/settings.ts';
import type { UpdateState } from '../updates.ts';
import { REDUCED_MOTION } from '../voice/dictation.ts';
import { EMBLEM_HEIGHT, EMBLEM_WIDTH, clamp, type Emblem } from './emblem.ts';
import { rasengan } from './rasengan.ts';
import { sharingan } from './sharingan.ts';
import './updateProgress.css';

const EMBLEMS: Record<AppIcon, Emblem> = { sharingan, rasengan };
const LEAVE_MS = 450;
// A fast download still takes this long to fill the picture.
const FULL_SECONDS = 1.6;

function words({ status, next, percent = 100, size = 0 }: UpdateState): [string, string] {
  const total = Math.round(size / 1e6);
  if (status !== 'downloading') return ['Restarting Joy…', 'Your terminals keep running'];
  if (percent === 100) return ['Checking that it is really from you', 'Your terminals keep running'];
  return [`Downloading Joy ${next}`, `${Math.round(total * percent / 100)} of ${total} MB · Esc to keep working`];
}

/** Covers the window while an update the user asked for downloads, then installs it. */
export function UpdateProgress({ state, icon }: { state: UpdateState; icon: AppIcon }): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  latest.current = state;
  const [leaving, setLeaving] = useState(false);

  useLayoutEffect(function open() { dialog.current?.showModal(); }, []);

  useEffect(function animate() {
    if (!canvas.current) return undefined;
    const { finishSeconds, prepare } = EMBLEMS[icon];
    const draw = prepare(canvas.current);
    const still = window.matchMedia(REDUCED_MOTION).matches;
    let [seconds, part, finish, before] = [still ? 1 : 0, 0, 0, performance.now()];
    let frame = requestAnimationFrame(function next(now) {
      const step = Math.min(0.05, (now - before) / 1000);
      before = now;
      const { status, percent = 100 } = latest.current;
      const target = status === 'downloading' ? percent / 100 : 1;
      if (still) part = target;
      else {
        seconds += step;
        part = Math.min(target, part + step / FULL_SECONDS);
      }
      if (status === 'ready' && part === 1) finish += step;
      draw({ seconds, step: still ? 0 : step, part, finish: still ? 0 : finish });
      if (still ? finish > 0 : finish >= finishSeconds) setLeaving(true);
      else frame = requestAnimationFrame(next);
    });
    return function stop(): void { cancelAnimationFrame(frame); };
  }, [icon]);

  useEffect(function installOnceDark() {
    if (!leaving) return undefined;
    const timer = setTimeout(() => window.joyUpdates?.install(), LEAVE_MS);
    return function cancel(): void { clearTimeout(timer); };
  }, [leaving]);

  const { status, percent = 100 } = state;
  const [title, detail] = words(state);
  return (
    <dialog ref={dialog} className="updating" aria-labelledby="updating-title" data-leaving={leaving ? '' : undefined}
      onCancel={(event) => { event.preventDefault(); if (status === 'downloading') window.joyUpdates?.hide(); }}>
      <div className="updating-card" data-icon={icon}>
        <canvas ref={canvas} style={{ width: EMBLEM_WIDTH, height: EMBLEM_HEIGHT }} aria-hidden="true" />
        <strong>{status === 'downloading' && percent < 100 ? `${percent}%` : '✓'}</strong>
        <h2 id="updating-title" role="status">{title}</h2>
        <p>{detail}</p>
      </div>
    </dialog>
  );
}
