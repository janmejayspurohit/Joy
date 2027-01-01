import { isHigh, speed, type Numbers } from './stats.ts';

const SHARPNESS = 2;
const HEIGHT = 22;
const GAP = 8;
const ARROW = { width: 8, height: 8.4 };
const FONT = '"Chakra Petch"';
const SPEEDS = [{ key: 'up', color: '#ff7a1a', top: 0.8, text: 8.8 }, { key: 'down', color: '#8b9aff', top: 11.8, text: 19.8 }] as const;
const TONES = [{ upTo: 50, color: '#2ed176' }, { upTo: 65, color: '#a8e84f' }, { upTo: 75, color: '#ffcd32' }];

/** The number ignores changes below a tenth. */
export function calm(shown: number, bytes: number): number {
  return Math.abs(bytes - shown) > shown / 10 ? bytes : shown;
}

/** One clear color for each step. Red starts where the tiles turn red. */
export function tone(percent: number): string {
  if (isHigh(percent)) return '#ff4242';
  return TONES.find(({ upTo }) => percent <= upTo)?.color ?? '#ff8a1f';
}

const shown = { up: 0, down: 0 };
let painted = '';

/** The item was taken away, so the next picture is needed even if it looks the same. */
export function forgetMenuBar(): void { painted = ''; }

/** The picture for the menu bar, or nothing when it would look the same as the last one. */
export async function paintMenuBar(numbers: Numbers): Promise<Uint8Array | undefined> {
  const meters = (['cpu', 'ram', 'gpu'] as const).map((key) => ({ label: key.toUpperCase(), percent: Math.round(numbers[key]) }));
  const speeds = SPEEDS.map((style) => {
    shown[style.key] = calm(shown[style.key], numbers[style.key]);
    return { ...style, words: speed(shown[style.key]) };
  });
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const look = JSON.stringify([dark, meters, speeds]);
  if (look === painted) return undefined;
  await Promise.all([600, 700].map((weight) => document.fonts.load(`${weight} 12px ${FONT}`)));

  const canvas = new OffscreenCanvas(0, HEIGHT * SHARPNESS);
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const width = (text: string, font: string): number => { context.font = font; return context.measureText(text).width; };
  const [label, value, amount, unit] = ['700 9px', '700 14px', '700 10.4px', '600 8.2px'].map((font) => `${font} ${FONT}`);
  let end = 0;
  const words = meters.map((meter) => {
    const room = width(meter.label, label);
    const middle = end + room / 2;
    end += room + GAP;
    return { ...meter, room, middle };
  });
  const arrows = end;
  const amounts = arrows + ARROW.width + 3;
  // macOS adds the space around it, the same as for its neighbours.
  canvas.width = Math.ceil(amounts + width('8.8', amount) + 2 + width('MB/s', unit)) * SHARPNESS;
  context.scale(SHARPNESS, SHARPNESS);
  const ink = dark ? '#fff' : '#000';
  const write = (text: string, x: number, y: number, font: string, align: CanvasTextAlign, color = ink, opacity = 1, room?: number): void => {
    Object.assign(context, { font, textAlign: align, globalAlpha: opacity, fillStyle: color });
    context.fillText(text, x, y, room);
  };
  words.forEach(({ label: word, percent, room, middle }) => {
    write(word, middle, 7.9, label, 'center', tone(percent));
    // 100 is squeezed a little, so the picture keeps its width.
    write(String(percent), middle, 20.6, value, 'center', ink, 1, room);
  });
  speeds.forEach(({ key, color, top, text, words: [number, per] }) => {
    context.save();
    context.translate(arrows, key === 'up' ? top : top + ARROW.height);
    if (key === 'down') context.scale(1, -1);
    Object.assign(context, { globalAlpha: 1, fillStyle: color });
    context.fill(new Path2D('M4 0 8 4.4H5.5v4h-3v-4H0z'));
    context.restore();
    write(number, amounts, text, amount, 'left');
    write(per, amounts + width(number, amount) + 2, text, unit, 'left', ink, 0.7);
  });
  painted = look;
  return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
}
