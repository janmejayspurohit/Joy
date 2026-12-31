export const EMBLEM_WIDTH = 380;
export const EMBLEM_HEIGHT = 270;
export const TURN = Math.PI * 2;

/** `part` goes from 0 to 1 with the download, and `rush` from 0 to 1 with the speed of the turn. `finish` counts the seconds since a finished update began to go in. `leaving` goes from 0 to 1 while the picture grows over the window. */
export type Frame = { seconds: number; step: number; part: number; rush: number; finish: number; leaving: number };
export type Draw = (frame: Frame) => void;
/** Where the middle of the picture is in the window, how large it is and how much of it shows. */
export type View = { x: number; y: number; scale: number; opacity: number };
/** The end of an update: the finished picture stays in its place for `stay` seconds, then grows for `grow` seconds. `view` says how it looks at a moment of that, from 0 to 1, on its way to filling the window. */
export type Ending = { stay: number; grow: number; easing: string; steps: number; view: (from: View, full: View, at: number) => View };
export type Emblem = { prepare: (canvas: HTMLCanvasElement) => Draw; ending: Ending };

export function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function ease(value: number): number {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
}

export function between(low: number, high: number): number {
  return low + Math.random() * (high - low);
}

export function many<T>(count: number, make: (index: number) => T): T[] {
  return Array.from({ length: count }, (_, index) => make(index));
}

export function drawingContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const scale = Math.max(2, window.devicePixelRatio * canvas.clientWidth / EMBLEM_WIDTH);
  canvas.width = EMBLEM_WIDTH * scale;
  canvas.height = EMBLEM_HEIGHT * scale;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('This window cannot draw.');
  c.scale(scale, scale);
  return c;
}

export function circle(c: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  c.beginPath();
  c.arc(x, y, radius, 0, TURN);
}

/** Light that has faded out completely at `outer`, so it never ends in an edge. */
export function radialLight(c: CanvasRenderingContext2D, x: number, y: number, inner: number, outer: number, stops: [number, string][]): CanvasGradient {
  const light = c.createRadialGradient(x, y, inner, x, y, outer);
  for (const [at, color] of stops) light.addColorStop(at, color);
  return light;
}

export function shockwaves(c: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, progress: number[]): void {
  for (const wave of progress) {
    if (wave <= 0 || wave >= 1) continue;
    c.strokeStyle = `rgba(${color}, ${(1 - wave) * 0.85})`;
    c.lineWidth = 5 * (1 - wave) + 0.5;
    circle(c, x, y, radius + wave * 130);
    c.stroke();
  }
}
