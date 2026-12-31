import type { ReactElement, RefObject } from 'react';

const BANDS = 12;
const STEPS = 8;
const COLORS = ['--good', '--good', '--warn', '--warn', '--bad', '--bad', '--cool', '--cool'];
// A bar falls from the top in 140 ms, at 50 paints a second.
const FALL = 1.2;
const UNLIT = 0.16;
const SHARPNESS = 2;

type Bars = { lit: number[]; colors: string[] };
const drawn = new WeakMap<HTMLCanvasElement, Bars>();

function barsOf(canvas: HTMLCanvasElement): Bars {
  const known = drawn.get(canvas);
  if (known) return known;
  const style = getComputedStyle(canvas);
  const bars = { lit: [], colors: COLORS.map((name) => style.getPropertyValue(name)) };
  drawn.set(canvas, bars);
  return bars;
}

// One small canvas: sliding every bar with CSS took several times the work.
export function paintMicWaveform(canvas: HTMLCanvasElement, levels: readonly number[]): void {
  const bars = barsOf(canvas);
  const lit = Array.from({ length: BANDS }, (_, band) => Math.max(1, Math.round(levels[band] * STEPS), (bars.lit[band] ?? 1) - FALL));
  const context = canvas.getContext('2d');
  if (!context || lit.every((height, band) => height === bars.lit[band])) return;
  bars.lit = lit;
  context.clearRect(0, 0, canvas.width, canvas.height);
  lit.forEach((height, band) => bars.colors.forEach((color, step) => {
    context.globalAlpha = Math.max(UNLIT, Math.min(1, height - step));
    context.fillStyle = color;
    context.fillRect(band * 6 * SHARPNESS, canvas.height - (step * 4 + 3) * SHARPNESS, 4 * SHARPNESS, 3 * SHARPNESS);
  }));
}

export function MicWaveform({ barsRef }: { barsRef: RefObject<HTMLCanvasElement | null> }): ReactElement {
  return <canvas ref={barsRef} className="mic-waveform" width={70 * SHARPNESS} height={31 * SHARPNESS} aria-hidden="true" />;
}
