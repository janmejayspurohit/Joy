import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { Release } from '../../../core/releases.ts';
import type { AppIcon } from '../../../core/settings.ts';
import { CloseButton } from '../preview/CloseButton.tsx';
import { REDUCED_MOTION } from '../voice/dictation.ts';
import { ease } from './emblem.ts';
import { EMBLEMS } from './emblems.ts';
import { NoteArt } from './NoteArt.tsx';
import { prepareSparks } from './sparks.ts';
import { useModal } from './useModal.ts';
import './whatsNew.css';

export type News = { version: string; from?: string; releases: Release[] };

const ALMOST_FULL = 0.999;
const FIRST_NOTE_MS = 2100;
const NEXT_NOTE_MS = 200;

/** What changed, shown once after an update: the emblem opens again, moves aside, and the notes fly out of it. */
export function WhatsNew({ news: { version, from, releases }, icon, onClose }: { news: News; icon: AppIcon; onClose: () => void }): ReactElement {
  const dialog = useModal();
  const emblem = useRef<HTMLCanvasElement>(null);
  const sky = useRef<HTMLCanvasElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  // An opening dialog gives the keyboard to a list that scrolls before it gives it to a button.
  useLayoutEffect(function readyForEnter() { done.current?.focus(); }, []);

  useEffect(function animate() {
    const [canvas, backdrop] = [emblem.current, sky.current];
    if (!canvas || !backdrop) return undefined;
    const draw = EMBLEMS[icon].prepare(canvas);
    if (window.matchMedia(REDUCED_MOTION).matches) {
      draw({ seconds: 2, step: 0, part: ALMOST_FULL, rush: 0, finish: 0 });
      return undefined;
    }
    const drawSparks = prepareSparks(backdrop, function middle() {
      const { x, y, width, height } = canvas.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    });
    let [seconds, before] = [0, performance.now()];
    let frame = requestAnimationFrame(function next(now) {
      const step = Math.min(0.05, (now - before) / 1000);
      before = now;
      seconds += step;
      draw({ seconds, step, part: ALMOST_FULL * ease(seconds / 1.1), rush: 1 - ease(seconds / 2), finish: 0 });
      drawSparks(seconds);
      frame = requestAnimationFrame(next);
    });
    return function stop(): void { cancelAnimationFrame(frame); };
  }, [icon]);

  let shown = 0;
  return (
    <dialog ref={dialog} className="whats-new" data-icon={icon} aria-labelledby="whats-new-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <canvas ref={sky} className="whats-new-sparks" aria-hidden="true" />
      <div className="whats-new-emblem">
        <canvas ref={emblem} aria-hidden="true" />
        <h2 id="whats-new-title">Joy {version}</h2>
        {from && <p>Updated from {from}</p>}
      </div>
      <div className="whats-new-list">
        <h3>What’s new</h3>
        <div>
          {releases.map((release) => <section key={release.version}>
            {releases.length > 1 && <h4>{release.version}</h4>}
            {release.notes.map(({ title, text, art }) => (
              <article key={title} style={{ animationDelay: `${FIRST_NOTE_MS + NEXT_NOTE_MS * shown++}ms` }}>
                {art && <NoteArt art={art} />}
                <div><b>{title}</b><p>{text}</p></div>
              </article>
            ))}
          </section>)}
        </div>
        <footer><span>Read it again in Settings → Updates</span><button ref={done} type="button" onClick={onClose}>Done</button></footer>
      </div>
      <CloseButton onClick={onClose} />
    </dialog>
  );
}
