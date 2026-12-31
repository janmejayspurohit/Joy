import type { SkyScene } from './sky.ts';

// The sun's place in degrees. Azimuth runs clockwise from north, so below 180 it is morning.
export type Sky = { elevation: number; azimuth: number; scene: SkyScene };
type Color = [red: number, green: number, blue: number];
type Gradient = [top: Color, middle: Color, bottom: Color];
type Mote = { x: number; y: number; size: number; pace: number; phase: number };

const NIGHT: Gradient = [[2, 3, 10], [4, 6, 20], [9, 14, 38]];
const NOON: Gradient = [[10, 50, 96], [20, 84, 136], [48, 126, 170]];
// From the sun far below the horizon to high above it.
const MORNING: [elevation: number, colors: Gradient][] = [
  [-16, NIGHT],
  [-8, [[4, 6, 22], [22, 20, 54], [70, 38, 70]]],
  [0, [[16, 30, 66], [92, 60, 96], [236, 128, 66]]],
  [11, [[14, 52, 92], [26, 86, 132], [70, 138, 170]]],
  [24, NOON],
];
const EVENING: typeof MORNING = [
  [-16, NIGHT],
  [-7, [[6, 8, 30], [24, 18, 58], [84, 40, 78]]],
  [1, [[22, 18, 58], [104, 42, 88], [240, 104, 44]]],
  [11, [[14, 44, 86], [40, 78, 120], [150, 116, 92]]],
  [24, NOON],
];
const OVERCAST: Color = [26, 32, 42];
const TREES = [{ x: 5, up: 128, size: 1 }, { x: 11, up: 126, size: 0.75 }, { x: 35, up: 135, size: 0.95 }];
const FULL_CIRCLE = Math.PI * 2;

const limit = (value: number): number => Math.min(1, Math.max(0, value));
const wrap = (value: number, size: number): number => ((value % size) + size) % size;
const mix = (from: Color, to: Color, share: number): Color => [0, 1, 2].map((part) => from[part] + (to[part] - from[part]) * share) as Color;
const mixAll = (from: Gradient, to: Gradient, share: number): Gradient => from.map((color, part) => mix(color, to[part], share)) as Gradient;
const css = (color: Color, alpha = 1): string => `rgb(${color.map(Math.round).join(' ')} / ${alpha})`;

function at(elevation: number, keys: typeof MORNING): Gradient {
  const next = keys.findIndex(([height]) => height > elevation);
  if (next < 1) return keys.at(next)![1];
  const [[low, from], [high, to]] = [keys[next - 1], keys[next]];
  return mixAll(from, to, (elevation - low) / (high - low));
}

const greyness = ({ dark, fog }: SkyScene): number => limit(Math.max(dark * 0.8, fog * 0.6));
export const nightShare = (elevation: number): number => limit((-1 - elevation) / 11);

// Morning and evening fade into each other around noon and midnight, so no color jumps.
export function skyColors({ elevation, azimuth, scene }: Sky): Gradient {
  const clear = mixAll(at(elevation, MORNING), at(elevation, EVENING), limit(0.5 - 1.5 * Math.sin(azimuth * Math.PI / 180)));
  return mixAll(clear, [OVERCAST, OVERCAST, OVERCAST], greyness(scene));
}

function motes(count: number): Mote[] {
  return Array.from({ length: count }, () => ({ x: Math.random(), y: Math.random(), size: Math.random(), pace: Math.random(), phase: Math.random() * FULL_CIRCLE }));
}

// Kept for as long as Joy is open, so a new minute changes only the light.
const STARS = motes(46);
const DROPS = motes(34);
const CLOUDS = motes(4);

type Picture = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function paintBackdrop(picture: Picture, sky: Sky, width: number, height: number): void {
  const [top, middle, bottom] = skyColors(sky);
  const air = picture.createLinearGradient(0, 0, 0, height);
  air.addColorStop(0, css(top));
  air.addColorStop(0.55, css(middle));
  air.addColorStop(0.9, css(bottom));
  picture.fillStyle = air;
  picture.fillRect(0, 0, width, height);
  // The light of the weather icon.
  const light = picture.createRadialGradient(width / 2, 24, 2, width / 2, 24, 120);
  light.addColorStop(0, sky.scene.night ? css([150, 165, 255], 0.3) : css([255, 205, 110], 0.42));
  light.addColorStop(1, 'transparent');
  picture.fillStyle = light;
  picture.fillRect(0, 0, width, 160);
}

function paintHills(picture: Picture, sky: Sky, width: number, height: number): void {
  const bottom = skyColors(sky)[2];
  picture.fillStyle = css(mix(bottom, [4, 5, 10], 0.72));
  picture.beginPath();
  picture.moveTo(0, height);
  picture.lineTo(0, height - 128);
  picture.quadraticCurveTo(12, height - 158, 24, height - 134);
  picture.quadraticCurveTo(33, height - 120, width, height - 142);
  picture.lineTo(width, height);
  picture.fill();
  // The house stands clear of the cup and rises above the hills. Its walls are a little lighter, so it shows at night too.
  picture.fillStyle = css(mix(bottom, [18, 20, 34], 0.8));
  picture.fillRect(17, height - 148, 13, 21);
  picture.fillRect(26, height - 159, 2.5, 8);
  picture.fillStyle = css(mix(bottom, [2, 2, 5], 0.9));
  picture.beginPath();
  picture.moveTo(14.5, height - 147);
  picture.lineTo(23.5, height - 156);
  picture.lineTo(32.5, height - 147);
  picture.fill();
  picture.beginPath();
  picture.moveTo(0, height);
  picture.lineTo(0, height - 130);
  picture.quadraticCurveTo(16, height - 122, 28, height - 134);
  picture.quadraticCurveTo(36, height - 140, width, height - 130);
  picture.lineTo(width, height);
  picture.fill();
  for (const { x, up, size } of TREES) {
    for (let branch = 0; branch < 3; branch += 1) {
      const half = (4.5 - branch * 0.9) * size;
      const foot = height - up - branch * 4 * size;
      picture.beginPath();
      picture.moveTo(x - half, foot);
      picture.lineTo(x + half, foot);
      picture.lineTo(x, foot - 7.6 * size);
      picture.fill();
    }
  }
  picture.fillStyle = css([255, 196, 96], 0.25 + 0.7 * nightShare(sky.elevation));
  for (const floor of [145, 138]) for (const window of [19.5, 24.7]) picture.fillRect(window, height - floor, 2.8, 3.6);
}

function drawStars(context: Picture, width: number, height: number, seconds: number, brightness: number): void {
  for (const { x: across, y: down, size, pace, phase } of STARS) {
    const drift = seconds * (0.15 + pace * 0.5);
    const x = wrap(across * width + drift * 0.9, width);
    const y = wrap(down * height - drift * 2.2, height);
    context.fillStyle = css([225, 232, 255], brightness * (0.35 + 0.65 * Math.abs(Math.sin(seconds * 0.7 + phase))));
    context.beginPath();
    // Some are short dashes, like in the sky where a pane lands.
    if (size > 0.86) {
      context.moveTo(x, y);
      context.lineTo(x + 3, y - 3);
      context.lineTo(x + 3.5, y - 2.5);
      context.lineTo(x + 0.5, y + 0.5);
    } else context.arc(x, y, 0.35 + size * 0.87, 0, FULL_CIRCLE);
    context.fill();
  }
}

function drawClouds(context: Picture, width: number, height: number, seconds: number, alpha: number): void {
  context.fillStyle = css([214, 226, 244], alpha);
  CLOUDS.forEach(({ x: across, size, pace }, index) => {
    const x = wrap(across * (width + 50) + seconds * (0.8 + pace * 1.2), width + 50) - 25;
    const y = (0.13 + index * 0.17) * height;
    context.beginPath();
    context.ellipse(x, y, 10.5 + size * 8.4, 4, 0, 0, FULL_CIRCLE);
    context.ellipse(x - 4, y - 3, 6, 5, 0, 0, FULL_CIRCLE);
    context.ellipse(x + 5, y - 2.5, 5, 4, 0, 0, FULL_CIRCLE);
    context.fill();
  });
}

function drawRain(context: Picture, width: number, height: number, seconds: number, amount: number): void {
  context.strokeStyle = css([130, 190, 255], 0.62);
  context.lineWidth = 0.8;
  context.beginPath();
  for (const { x, y: down, pace } of DROPS.slice(0, Math.round(DROPS.length * amount))) {
    const y = (down + seconds * (0.12 + pace * 0.12)) % 1 * height;
    context.moveTo(x * width, y);
    context.lineTo(x * width - 1.2, y + 7);
  }
  context.stroke();
}

function drawSnow(context: Picture, width: number, height: number, seconds: number, amount: number): void {
  context.fillStyle = css([240, 248, 255], 0.9);
  for (const { x, y: down, pace, phase } of DROPS.slice(0, Math.round(DROPS.length * amount))) {
    const y = (down + seconds * (0.04 + pace * 0.04)) % 1 * height;
    context.beginPath();
    context.arc(x * width + Math.sin(seconds * 0.8 + phase) * 3, y, 0.9, 0, FULL_CIRCLE);
    context.fill();
  }
}

// Returns a function that draws the sky at a moment. What stands still is painted only once.
export function paintSky(context: CanvasRenderingContext2D, sky: Sky, width: number, height: number, scale: number): (seconds: number) => void {
  function layer(paint: typeof paintHills): OffscreenCanvas {
    const canvas = new OffscreenCanvas(width * scale, height * scale);
    const picture = canvas.getContext('2d')!;
    picture.scale(scale, scale);
    paint(picture, sky, width, height);
    return canvas;
  }
  const { scene, elevation } = sky;
  const backdrop = layer(paintBackdrop);
  const hills = layer(paintHills);
  const night = nightShare(elevation);
  const starlight = night * (1 - Math.min(0.75, greyness(scene) * 1.7));
  const isClear = scene.kind === 'clear';
  return function draw(seconds) {
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.drawImage(backdrop, 0, 0, width, height);
    if (starlight > 0) drawStars(context, width, height, seconds, starlight);
    if (!isClear || night < 0.3) drawClouds(context, width, height, seconds, isClear ? 0.16 : 0.3);
    if (scene.rain) drawRain(context, width, height, seconds, scene.rain);
    if (scene.snow) drawSnow(context, width, height, seconds, scene.snow);
    context.drawImage(hills, 0, 0, width, height);
  };
}
