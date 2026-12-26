import type { ReactElement, RefObject } from 'react';

const BANDS = 12;
const STEPS = 8;

export function paintMicWaveform(meter: HTMLElement, levels: readonly number[]): void {
  Array.from(meter.children as HTMLCollectionOf<HTMLElement>).forEach((band, index) => {
    const level = levels[index];
    const magnitude = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
    const lit = Math.max(1, Math.round(magnitude * STEPS));
    band.toggleAttribute('data-falling', lit < Number(band.dataset.lit ?? 1));
    band.dataset.lit = String(lit);
    band.style.setProperty('--lit', String(lit / STEPS));
  });
}

export function MicWaveform({ barsRef }: { barsRef: RefObject<HTMLSpanElement | null> }): ReactElement {
  return (
    <span ref={barsRef} className="mic-waveform" aria-hidden="true">
      {Array.from({ length: BANDS }, (_, index) => <span key={index} />)}
    </span>
  );
}
