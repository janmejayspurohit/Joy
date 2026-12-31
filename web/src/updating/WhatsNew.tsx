import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { Release } from '../../../core/releases.ts';
import type { AppIcon } from '../../../core/settings.ts';
import { CloseButton } from '../preview/CloseButton.tsx';
import { REDUCED_MOTION } from '../voice/dictation.ts';
import { ease } from './emblem.ts';
import { EMBLEMS } from './emblems.ts';
import { useModal } from './useModal.ts';
import './whatsNew.css';

export type News = { version: string; from?: string; releases: Release[]; open: boolean };
type Props = { news: News; icon: AppIcon; onOpen: () => void; onClose: () => void };

const ALMOST_FULL = 0.999;

/** The emblem opens once and then turns slowly. */
function OpeningEmblem({ icon }: { icon: AppIcon }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(function animate() {
    if (!canvas.current) return undefined;
    const draw = EMBLEMS[icon].prepare(canvas.current);
    if (window.matchMedia(REDUCED_MOTION).matches) {
      draw({ seconds: 2, step: 0, part: ALMOST_FULL, rush: 0, finish: 0, leaving: 0 });
      return undefined;
    }
    let [seconds, before] = [0, performance.now()];
    let frame = requestAnimationFrame(function next(now) {
      const step = Math.min(0.05, (now - before) / 1000);
      before = now;
      seconds += step;
      draw({ seconds, step, part: ALMOST_FULL * ease(seconds / 0.9), rush: 0.5 * (1 - ease(seconds / 1.4)), finish: 0, leaving: 0 });
      frame = requestAnimationFrame(next);
    });
    return function stop(): void { cancelAnimationFrame(frame); };
  }, [icon]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

function NewsCard({ news: { version, from, releases }, icon, onClose }: Omit<Props, 'onOpen'>): ReactElement {
  const dialog = useModal();
  const done = useRef<HTMLButtonElement>(null);
  // An opening dialog gives the keyboard to a list that scrolls before it gives it to a button.
  useLayoutEffect(function readyForEnter() { done.current?.focus(); }, []);
  return (
    <dialog ref={dialog} className="whats-new" data-icon={icon} aria-labelledby="whats-new-title" closedby="any"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <OpeningEmblem icon={icon} />
        <h2 id="whats-new-title">Joy {version}</h2>
        {from && <p>Updated from {from}</p>}
      </header>
      <div className="whats-new-list">
        {releases.map((release) => <section key={release.version}>
          {releases.length > 1 && <h3>{release.version}</h3>}
          {release.notes.map(({ title, text }) => <article key={title}><b>{title}</b><p>{text}</p></article>)}
        </section>)}
      </div>
      <footer><span>Read it again in Settings → Updates</span><button ref={done} type="button" onClick={onClose}>Done</button></footer>
      <CloseButton onClick={onClose} />
    </dialog>
  );
}

/** What changed, shown once after an update: a small pill that opens into a card, or leaves by itself. */
export function WhatsNew({ news, icon, onOpen, onClose }: Props): ReactElement {
  if (news.open) return <NewsCard news={news} icon={icon} onClose={onClose} />;
  // A click leaves the keyboard in the terminal, which gets it back when the card closes.
  return (
    <button type="button" className="update-pill" data-icon={icon} onMouseDown={(event) => event.preventDefault()} onClick={onOpen}
      onAnimationEnd={({ animationName }) => { if (animationName === 'update-pill-leaves') onClose(); }}>
      <OpeningEmblem icon={icon} />Joy {news.version} <span>What’s new</span>
    </button>
  );
}
