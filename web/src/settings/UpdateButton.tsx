import { useState, type CSSProperties, type ReactElement } from 'react';
import type { UpdateState } from '../updates.ts';
import { REDUCED_MOTION } from '../voice/dictation.ts';

const SPARKS = Array.from({ length: 14 }, (_, index) => {
  const angle = index / 14 * Math.PI * 2;
  const [x, y] = [Math.cos(angle), Math.sin(angle)];
  return { '--from': `${x * 70}px ${y * 14}px`, '--to': `${x * (105 + index % 3 * 14)}px ${y * (38 + index % 4 * 8)}px` } as CSSProperties;
});

export type Look = { shown: UpdateState; check: () => void; filled: () => void };

/** An answer can come back in an instant. The button fills up once first, so a check that someone asked for can be seen. */
export function useLook(state: UpdateState): Look {
  const [look, setLook] = useState<'none' | 'filling' | 'filled'>('none');
  const { status } = state;
  const shown = status === 'latest' && look !== 'filled' ? { ...state, status: look === 'filling' ? 'checking' as const : 'idle' as const } : state;
  return {
    shown,
    check() {
      setLook(window.matchMedia(REDUCED_MOTION).matches ? 'filled' : 'filling');
      window.joyUpdates?.update();
    },
    filled: () => setLook('filled'),
  };
}

export function UpdateButton({ shown: { status }, check, filled }: Look): ReactElement {
  if (status === 'checking') return <button type="button" className="update-now" data-look="checking" disabled>
    <i onAnimationEnd={filled} /><span>Checking…</span>
  </button>;
  if (status === 'latest') return <button type="button" className="update-now" data-look="latest" disabled>
    {SPARKS.map((style, index) => <i key={index} style={style} />)}
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.6 4.6L19 7.5" /></svg>Already up to date
  </button>;
  return <button type="button" className="update-now" data-ready={status === 'ready' ? '' : undefined} onClick={check}>{status === 'ready' ? 'Install now' : 'Check for updates'}</button>;
}
