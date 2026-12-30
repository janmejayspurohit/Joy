import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { core } from './client.ts';
import { REDUCED_MOTION } from './voice/dictation.ts';
import './errorBanner.css';

const STAYS_MS = 10_000;
const TWITCHES_EVERY_MS = 2300;
const STEP_MS = 45;
const SLICES = Array.from({ length: 9 }, (_, index) => index);

// How far the picture is torn apart at each step: 0 is whole.
const ARRIVING = Array.from({ length: 14 }, (_, step) => (1 - step / 13) ** 3);
const TWITCHING = Array.from({ length: 4 }, () => 0.3);
const LEAVING = Array.from({ length: 16 }, (_, step) => 0.15 + 1.4 * step / 15);

// For a moment, loose slices of the banner stand in for it.
function tear(banner: HTMLElement, strengths: readonly number[]): Animation {
  const [face, ...slices] = banner.children;
  const duration = window.matchMedia(REDUCED_MOTION).matches ? 0 : strengths.length * STEP_MS;
  slices.forEach((slice) => slice.animate(strengths.map((strength) => ({
    easing: 'steps(1)',
    visibility: Math.random() < strength - 0.55 ? 'hidden' : 'visible',
    transform: `translateX(${(Math.random() - 0.5) * 70 * strength}px)`,
    textShadow: `${-4 * strength - 2}px 0 #00e5ffaa, ${4 * strength + 2}px 0 #ff00c8aa`,
  })), duration));
  return face.animate({ opacity: [0, 0] }, duration);
}

function Picture({ message, onClose }: { message: string; onClose?: () => void }): ReactElement {
  return <>
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 21 20H3ZM12 10v4.500M12 17.300v.01" /></svg>
    <p>{message}</p>
    <button type="button" title="Close" disabled={!onClose} onClick={onClose}>
      <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      <span className="sr-only">Close</span>
    </button>
  </>;
}

// Lies over the top of the window, so nothing moves. It closes by itself, but not under the pointer.
export function ErrorBanner({ message }: { message: string }): ReactElement {
  const banner = useRef<HTMLDivElement>(null);
  const left = useRef(STAYS_MS);
  const [held, setHeld] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useLayoutEffect(function arrive() { if (banner.current) tear(banner.current, ARRIVING); }, []);

  useEffect(function twitch() {
    if (leaving) return undefined;
    const timer = setInterval(() => { if (banner.current) tear(banner.current, TWITCHING); }, TWITCHES_EVERY_MS);
    return () => clearInterval(timer);
  }, [leaving]);

  useEffect(function countDown() {
    if (held || leaving) return undefined;
    const since = performance.now();
    const timer = setTimeout(() => setLeaving(true), left.current);
    return function pause(): void {
      clearTimeout(timer);
      left.current -= performance.now() - since;
    };
  }, [held, leaving]);

  useEffect(function leave() {
    if (!leaving || !banner.current) return undefined;
    const end = tear(banner.current, LEAVING);
    end.onfinish = () => core.clearError();
    return function stay(): void { end.onfinish = null; };
  }, [leaving]);

  return <div ref={banner} className="error-banner" data-leaving={leaving ? '' : undefined} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
    <div role="alert"><Picture message={message} onClose={() => setLeaving(true)} /></div>
    {SLICES.map((slice) => <div key={slice} aria-hidden="true" style={{ '--slice': slice }}><Picture message={message} /></div>)}
  </div>;
}
