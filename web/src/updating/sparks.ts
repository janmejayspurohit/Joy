import { TURN, between, circle, clamp, many } from './emblem.ts';

const COUNT = 70;

/** Sparks that drift out from the emblem over the whole window. `at` gives the emblem's middle. */
export function prepareSparks(canvas: HTMLCanvasElement, at: () => { x: number; y: number }): (seconds: number) => void {
  const c = canvas.getContext('2d');
  const sparks = many(COUNT, () => ({ angle: between(0, TURN), start: Math.random(), speed: between(0.05, 0.17), size: between(0.5, 2) }));
  const color = getComputedStyle(canvas).color;
  return function draw(seconds) {
    if (!c) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    const scale = window.devicePixelRatio;
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
    }
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, width, height);
    c.fillStyle = color;
    const { x, y } = at();
    for (const spark of sparks) {
      const progress = (spark.start + seconds * spark.speed) % 1;
      const distance = width * (0.1 + progress * 0.46);
      const angle = spark.angle + progress * 0.9;
      c.globalAlpha = Math.sin(progress * Math.PI) * 0.75 * clamp(seconds - 0.6);
      circle(c, x + Math.cos(angle) * distance, y + Math.sin(angle) * distance * 0.72, spark.size);
      c.fill();
    }
  };
}
