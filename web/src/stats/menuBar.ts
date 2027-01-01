import { speed, type Numbers } from './stats.ts';

const SHARPNESS = 2;
const HEIGHT = 22;
const BAR = 20;
const GAP = 8;
const ARROW = 3.3;
const STROKE = 1.3;
const FONT = '"Chakra Petch"';
const SPEEDS = [{ key: 'up', color: '#ff7a1a', tip: 9.5, step: -2.1, text: 8.6 }, { key: 'down', color: '#7d8fff', tip: 12.5, step: 2.1, text: 19.6 }] as const;
// Bytes a second that light one more arrow.
const ARROWS = [1e3, 5e4, 1e6, 1e7];

type Flow = { lit: number; shown: number };

/** An arrow goes out only at half the speed that lit it, and the number ignores changes below a tenth. */
export function calm({ lit, shown }: Flow, bytes: number): Flow {
  let next = lit;
  while (next < ARROWS.length && bytes >= ARROWS[next]) next += 1;
  while (next > 0 && bytes < ARROWS[next - 1] / 2) next -= 1;
  return { lit: next, shown: Math.abs(bytes - shown) > shown / 10 ? bytes : shown };
}

/** Green while there is room, yellow at three quarters, red when full. */
export function tone(percent: number): string {
  const mix = (from: number[], to: number[], part: number): string => `rgb(${from.map((value, i) => Math.round(value + (to[i] - value) * Math.min(1, Math.max(0, part)))).join()})`;
  const [green, yellow, red] = [[46, 209, 118], [255, 205, 50], [255, 66, 66]];
  return percent < 75 ? mix(green, yellow, (percent - 45) / 30) : mix(yellow, red, (percent - 75) / 20);
}

const flow: Record<'up' | 'down', Flow> = { up: { lit: 0, shown: 0 }, down: { lit: 0, shown: 0 } };
let painted = '';

/** The item was taken away, so the next picture is needed even if it looks the same. */
export function forgetMenuBar(): void { painted = ''; }

/** The picture for the menu bar, or nothing when it would look the same as the last one. */
export async function paintMenuBar(numbers: Numbers): Promise<Uint8Array | undefined> {
  const meters = (['cpu', 'ram', 'gpu'] as const).map((key) => ({ label: key.toUpperCase(), percent: Math.round(numbers[key]) }));
  const speeds = SPEEDS.map((style) => {
    flow[style.key] = calm(flow[style.key], numbers[style.key]);
    return { ...style, lit: flow[style.key].lit, words: speed(flow[style.key].shown) };
  });
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const look = JSON.stringify([dark, meters, speeds]);
  if (look === painted) return undefined;
  await Promise.all([600, 700].map((weight) => document.fonts.load(`${weight} 12px ${FONT}`)));

  const canvas = new OffscreenCanvas(0, HEIGHT * SHARPNESS);
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const width = (text: string, font: string): number => { context.font = font; return context.measureText(text).width; };
  const [amount, unit] = [`700 10.6px ${FONT}`, `600 8.3px ${FONT}`];
  const arrows = meters.length * (BAR + GAP) + STROKE / 2;
  const amounts = arrows + 2 * ARROW + STROKE / 2 + 2;
  // macOS adds the space around it, the same as for its neighbours.
  canvas.width = Math.ceil(amounts + width('8.8', amount) + 2 + width('MB/s', unit)) * SHARPNESS;
  context.scale(SHARPNESS, SHARPNESS);
  const ink = dark ? '#fff' : '#000';
  const write = (text: string, x: number, y: number, font: string, align: CanvasTextAlign, opacity = 1): void => {
    Object.assign(context, { font, textAlign: align, globalAlpha: opacity, fillStyle: ink });
    context.fillText(text, x, y);
  };
  const bar = (x: number, length: number, color: string, opacity: number): void => {
    Object.assign(context, { globalAlpha: opacity, fillStyle: color });
    context.beginPath();
    context.roundRect(x, 18.9, length, 2.7, 1.35);
    context.fill();
  };
  meters.forEach(({ label, percent }, i) => {
    const left = i * (BAR + GAP);
    context.letterSpacing = '0.3px';
    write(label, left + BAR / 2, 5.9, `700 7.5px ${FONT}`, 'center', 0.62);
    context.letterSpacing = '0px';
    write(String(percent), left + BAR / 2, 16.9, `700 12.2px ${FONT}`, 'center');
    bar(left, BAR, ink, 0.2);
    bar(left, Math.max(2.7, percent / 100 * BAR), tone(percent), 1);
  });
  Object.assign(context, { lineWidth: STROKE, lineCap: 'round', lineJoin: 'round' });
  speeds.forEach(({ color, tip, step, text, lit, words }) => {
    context.strokeStyle = color;
    ARROWS.forEach((_, i) => {
      const y = tip + i * step;
      context.globalAlpha = i < lit ? 1 : 0.22;
      context.beginPath();
      context.moveTo(arrows, y);
      context.lineTo(arrows + ARROW, y + Math.sign(step) * 2.4);
      context.lineTo(arrows + 2 * ARROW, y);
      context.stroke();
    });
    write(words[0], amounts, text, amount, 'left');
    write(words[1], amounts + width(words[0], amount) + 2, text, unit, 'left', 0.7);
  });
  painted = look;
  return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
}
