import { useEffect, useRef, type ReactElement } from 'react';
import { core } from '../client.ts';
import { watchSight } from '../sight.ts';
import { paintSky, type Sky } from './skyPainting.ts';
import { WeatherBar } from './WeatherBar.tsx';

const FRAME_MS = 1000 / 15;
const LONGEST_STEP_MS = 100;

// The sky outside, behind the icons, and the weather logo. Like the orb they have no clock of their own: they move when a terminal prints, and share that repaint.
export function SkyStrip({ sky, summary }: { sky: Sky; summary: string }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const logo = useRef<HTMLDivElement>(null);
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
    const sight = watchSight(element);
    const stop = core.onPty(function move(message) {
      const now = performance.now();
      if (message.ev !== 'data' || message.replay || now < last + FRAME_MS || still.matches || !document.hasFocus() || !sight.seen()) return;
      const step = Math.min(now - last, LONGEST_STEP_MS);
      moved.current += step;
      last = now;
      draw?.(moved.current / 1000);
      for (const animation of logo.current?.getAnimations({ subtree: true }) ?? []) animation.currentTime = Number(animation.currentTime) + step;
    });
    return function hide() {
      size.disconnect();
      sight.stop();
      stop();
    };
  }, [sky]);
  return <><canvas className="sky" ref={canvas} aria-hidden="true" /><WeatherBar ref={logo} scene={sky.scene} summary={summary} /></>;
}
