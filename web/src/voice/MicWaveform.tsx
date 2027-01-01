import type { ReactElement, RefObject } from 'react';
import { barHeight, type Glide } from './barHeight.ts';

const BANDS = 12;
const STEPS = 8;
const COLORS = ['--good', '--good', '--warn', '--warn', '--bad', '--bad', '--cool', '--cool'];
const UNLIT = 0.16;
const SHARPNESS = 2;
const PITCH = 4;
const BLOCK = 3;

type Bars = { glides: Glide[]; colors: string[]; frame?: number };
const drawn = new WeakMap<HTMLCanvasElement, Bars>();

function barsOf(canvas: HTMLCanvasElement): Bars {
  const known = drawn.get(canvas);
  if (known) return known;
  const style = getComputedStyle(canvas);
  const bars = { glides: Array.from({ length: BANDS }, () => ({ from: 0, to: 0, at: 0 })), colors: COLORS.map((name) => style.getPropertyValue(name)) };
  drawn.set(canvas, bars);
  return bars;
}

/** Starts the bars toward the new levels. Nothing is drawn while they all stand still. */
export function paintMicWaveform(canvas: HTMLCanvasElement, levels: readonly number[]): void {
  const bars = barsOf(canvas);
  const now = performance.now();
  bars.glides = bars.glides.map((glide, band) => {
    const to = Math.max(1, Math.round(levels[band] * STEPS));
    return to === glide.to ? glide : { from: barHeight(glide, now), to, at: now };
  });
  if (bars.frame === undefined && bars.glides.some(({ at }) => at === now)) draw(canvas, bars);
}

// One small canvas: sliding every bar with CSS took several times the work.
function draw(canvas: HTMLCanvasElement, bars: Bars): void {
  const now = performance.now();
  const heights = bars.glides.map((glide) => barHeight(glide, now));
  bars.frame = heights.some((height, band) => height !== bars.glides[band].to) ? requestAnimationFrame(() => draw(canvas, bars)) : undefined;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(SHARPNESS, 0, 0, SHARPNESS, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  const floor = canvas.height / SHARPNESS;
  heights.forEach((height, band) => bars.colors.forEach((color, step) => {
    const bottom = floor - step * PITCH;
    const lit = Math.min(BLOCK, height * floor / STEPS - step * PITCH);
    context.fillStyle = color;
    context.globalAlpha = UNLIT;
    context.fillRect(band * 6, bottom - BLOCK, 4, BLOCK);
    if (lit <= 0) return;
    context.globalAlpha = 1;
    context.fillRect(band * 6, bottom - lit, 4, lit);
  }));
}

export function MicWaveform({ barsRef }: { barsRef: RefObject<HTMLCanvasElement | null> }): ReactElement {
  return <canvas ref={barsRef} className="mic-waveform" width={70 * SHARPNESS} height={31 * SHARPNESS} aria-hidden="true" />;
}
