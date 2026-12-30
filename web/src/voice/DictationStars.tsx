import { useEffect, useRef, type ReactElement } from 'react';

const STAR_COUNT = 24;
const DRIFT_STEPS = 16;
const DRIFT_SPEED = 0.3;
// The share of the pane a star wanders over, as a percentage.
const WANDER = 30;

function driftFrames(homeX: number, homeY: number): Keyframe[] {
  const points = [{ x: 0, y: 0 }];
  for (let step = 0; step < DRIFT_STEPS; step += 1) {
    const previous = points[step];
    points.push({
      x: previous.x + Math.random() * 2 - 1,
      y: previous.y + Math.random() * 2 - 1,
    });
  }
  const last = points[DRIFT_STEPS];
  // Close the random walk before rounding its turns.
  const loop = points.slice(0, -1).map(({ x, y }, index) => {
    const progress = index / DRIFT_STEPS;
    return { x: x - last.x * progress, y: y - last.y * progress };
  });
  let rounded = loop;
  for (let pass = 0; pass < 2; pass += 1) {
    const path = rounded;
    rounded = path.flatMap((point, index) => {
      const next = path[(index + 1) % path.length];
      return [0.25, 0.75].map(weight => ({
        x: point.x + (next.x - point.x) * weight,
        y: point.y + (next.y - point.y) * weight,
      }));
    });
  }
  const xs = rounded.map(({ x }) => x);
  const ys = rounded.map(({ y }) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const rangeX = Math.max(Number.EPSILON, Math.max(...xs) - minX);
  const rangeY = Math.max(Number.EPSILON, Math.max(...ys) - minY);
  const path = rounded.map(({ x, y }) => ({
    x: homeX + ((x - minX) / rangeX - 0.5) * WANDER,
    y: homeY + ((y - minY) / rangeY - 0.5) * WANDER,
  }));
  let distance = 0;
  const frames = [...path, path[0]].map(({ x, y }, index) => {
    const previous = path[index - 1] ?? path[0];
    distance += Math.hypot(x - previous.x, y - previous.y);
    return { transform: `translate(${x.toFixed(2)}cqw, ${y.toFixed(2)}cqh)`, offset: distance };
  });
  const length = Math.max(Number.EPSILON, distance);
  return frames.map(frame => ({ ...frame, offset: frame.offset / length }));
}

function animateLayer(layer: HTMLDivElement | null, minDuration: number): Animation[] {
  if (!layer) return [];
  const shift = Math.floor(Math.random() * STAR_COUNT);
  // Each star gets its own column and row, a little beyond the edges, so the sky is even up to the corners.
  const place = (slot: number): number => (slot + Math.random()) / STAR_COUNT * 110 - 5;
  return Array.from(layer.children, (star, index) => {
    const duration = minDuration + Math.random() * 4500;
    const animation = star.animate(driftFrames(place(index), place((index * 7 + shift) % STAR_COUNT)), { duration, iterations: Infinity });
    animation.currentTime = Math.random() * duration;
    animation.playbackRate = DRIFT_SPEED;
    return animation;
  });
}

export function DictationStars(): ReactElement {
  const far = useRef<HTMLDivElement>(null);
  const near = useRef<HTMLDivElement>(null);

  useEffect(function watchMotionPreference() {
    const staticSky = window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
    let animations: Animation[] = [];

    function cancel(): void {
      animations.forEach(animation => animation.cancel());
      animations = [];
    }

    function update(): void {
      cancel();
      if (staticSky.matches) return;
      animations = [...animateLayer(far.current, 17000), ...animateLayer(near.current, 13000)];
    }

    staticSky.addEventListener('change', update);
    update();
    return function cleanup(): void {
      staticSky.removeEventListener('change', update);
      cancel();
    };
  }, []);

  return <>
    <div ref={far} className="term-dictation-stars" data-depth="far" aria-hidden="true">
      {Array.from({ length: STAR_COUNT }, (_, index) => <span key={index} />)}
    </div>
    <div ref={near} className="term-dictation-stars" data-depth="near" aria-hidden="true">
      {Array.from({ length: STAR_COUNT }, (_, index) => <span key={index} />)}
    </div>
  </>;
}
