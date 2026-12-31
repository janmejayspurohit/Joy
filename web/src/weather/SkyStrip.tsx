import { useEffect, useRef, type ReactElement } from 'react';
import { core } from '../client.ts';
import { paintSky, type Sky } from './skyPainting.ts';

const FRAME_MS = 1000 / 15;
const LONGEST_STEP_MS = 100;

// The sky outside, behind the icons. Like the orb it has no clock of its own: it moves when a terminal prints, and shares that repaint.
export function SkyStrip({ sky }: { sky: Sky }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const moved = useRef(0);
  useEffect(function showSky() {
    const element = canvas.current;
    const context = element?.getContext('2d', { alpha: false });
    if (!element || !context) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let draw: ((seconds: number) => void) | undefined;
    let last = performance.now();
    const size = new ResizeObserver(function fit() {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      const scale = window.devicePixelRatio;
      Object.assign(element, { width: Math.round(width * scale), height: Math.round(height * scale) });
      draw = paintSky(context, sky, width, height, scale);
      draw(moved.current / 1000);
    });
    size.observe(element);
    const stop = core.onPty(function move(message) {
      const now = performance.now();
      if (message.ev !== 'data' || message.replay || now < last + FRAME_MS || still.matches || !document.hasFocus()) return;
      moved.current += Math.min(now - last, LONGEST_STEP_MS);
      last = now;
      draw?.(moved.current / 1000);
    });
    return function hide() {
      size.disconnect();
      stop();
    };
  }, [sky]);
  return <canvas className="sky" ref={canvas} aria-hidden="true" />;
}
