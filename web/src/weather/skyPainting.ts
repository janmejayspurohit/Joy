import type { SkyScene } from './sky.ts';

// The sun's place in degrees. Azimuth runs clockwise from north, so below 180 it is morning.
export type Sky = { elevation: number; azimuth: number; scene: SkyScene; light?: boolean };
type Color = [red: number, green: number, blue: number];
type Gradient = [top: Color, middle: Color, bottom: Color];
type Key = [elevation: number, colors: Gradient];
type Mote = { x: number; y: number; size: number; pace: number; phase: number };
// How far the color of the horizon goes towards another one.
type Tint = [color: Color, share: number];
type Look = {
  morning: Key[]; evening: Key[]; overcast: Color; stars: Color; rain: Color;
  clouds: { color: Color; clear: number; covered: number };
  farHill: Tint; nearHill: Tint; trees: Tint; walls: Tint; roof: Tint;
  windows: (night: number) => string;
};

const FULL_CIRCLE = Math.PI * 2;

const limit = (value: number): number => Math.min(1, Math.max(0, value));
const wrap = (value: number, size: number): number => ((value % size) + size) % size;
const mix = (from: Color, to: Color, share: number): Color => [0, 1, 2].map((part) => from[part] + (to[part] - from[part]) * share) as Color;
const mixAll = (from: Gradient, to: Gradient, share: number): Gradient => from.map((color, part) => mix(color, to[part], share)) as Gradient;
const css = (color: Color, alpha = 1): string => `rgb(${color.map(Math.round).join(' ')} / ${alpha})`;

const NIGHT: Gradient = [[2, 3, 10], [4, 6, 20], [9, 14, 38]];
const NOON: Gradient = [[10, 50, 96], [20, 84, 136], [48, 126, 170]];
const SHADE: Tint = [[2, 2, 5], 0.9];
// The keys run from the sun far below the horizon to high above it.
const DARK: Look = {
  morning: [
    [-16, NIGHT],
    [-8, [[4, 6, 22], [22, 20, 54], [70, 38, 70]]],
    [0, [[16, 30, 66], [92, 60, 96], [236, 128, 66]]],
    [11, [[14, 52, 92], [26, 86, 132], [70, 138, 170]]],
    [24, NOON],
  ],
  evening: [
    [-16, NIGHT],
    [-7, [[6, 8, 30], [24, 18, 58], [84, 40, 78]]],
    [1, [[22, 18, 58], [104, 42, 88], [240, 104, 44]]],
    [11, [[14, 44, 86], [40, 78, 120], [150, 116, 92]]],
    [24, NOON],
  ],
  overcast: [26, 32, 42],
  stars: [225, 232, 255],
  rain: [130, 190, 255],
  clouds: { color: [214, 226, 244], clear: 0.16, covered: 0.3 },
  farHill: [[4, 5, 10], 0.72],
  nearHill: SHADE,
  trees: SHADE,
  walls: [[18, 20, 34], 0.8],
  roof: SHADE,
  windows: (night) => css([255, 196, 96], 0.25 + 0.7 * night),
};

const PALE_NIGHT: Gradient = [[176, 184, 224], [202, 206, 236], [226, 222, 242]];
const PALE_NOON: Gradient = [[158, 206, 242], [192, 224, 247], [226, 241, 251]];
const paleKeys = (horizon: Gradient): Key[] => [
  [-16, PALE_NIGHT],
  [-8, mixAll(PALE_NIGHT, horizon, 0.35)],
  [1, horizon],
  [11, mixAll(horizon, PALE_NOON, 0.75)],
  [24, PALE_NOON],
];
const LIGHT: Look = {
  morning: paleKeys([[184, 206, 238], [240, 214, 224], [255, 210, 172]]),
  evening: paleKeys([[192, 188, 232], [242, 200, 214], [255, 196, 150]]),
  overcast: [208, 214, 224],
  stars: [104, 108, 176],
  rain: [58, 112, 188],
  clouds: { color: [255, 255, 255], clear: 0.42, covered: 0.78 },
  farHill: [[138, 176, 158], 0.7],
  nearHill: [[172, 204, 184], 0.8],
  trees: [[84, 134, 112], 0.8],
  walls: [[255, 250, 240], 0.85],
  roof: [[186, 98, 82], 0.85],
  windows: (night) => css(mix([122, 158, 188], [240, 158, 40], night)),
};
const lookOf = ({ light }: Sky): Look => (light ? LIGHT : DARK);

const TREES = [{ x: 5, up: 128, size: 1 }, { x: 11, up: 126, size: 0.75 }, { x: 35, up: 135, size: 0.95 }];

function at(elevation: number, keys: Key[]): Gradient {
  const next = keys.findIndex(([height]) => height > elevation);
  if (next < 1) return keys.at(next)![1];
  const [[low, from], [high, to]] = [keys[next - 1], keys[next]];
  return mixAll(from, to, (elevation - low) / (high - low));
}

const greyness = ({ dark, fog }: SkyScene): number => limit(Math.max(dark * 0.8, fog * 0.6));
export const nightShare = (elevation: number): number => limit((-1 - elevation) / 11);

// Morning and evening fade into each other around noon and midnight, so no color jumps.
export function skyColors(sky: Sky): Gradient {
  const { elevation, azimuth, scene } = sky;
  const { morning, evening, overcast } = lookOf(sky);
  const clear = mixAll(at(elevation, morning), at(elevation, evening), limit(0.5 - 1.5 * Math.sin(azimuth * Math.PI / 180)));
  return mixAll(clear, [overcast, overcast, overcast], greyness(scene));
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
}

function paintHills(picture: Picture, sky: Sky, width: number, height: number): void {
  const bottom = skyColors(sky)[2];
  const { farHill, nearHill, trees, walls, roof, windows } = lookOf(sky);
  const tint = ([color, share]: Tint): string => css(mix(bottom, color, share));
  picture.fillStyle = tint(farHill);
  picture.beginPath();
  picture.moveTo(0, height);
  picture.lineTo(0, height - 128);
  picture.quadraticCurveTo(12, height - 158, 24, height - 134);
  picture.quadraticCurveTo(33, height - 120, width, height - 142);
  picture.lineTo(width, height);
  picture.fill();
  // The house stands clear of the cup and rises above the hills. Its walls are lighter, so it shows at night too.
  picture.fillStyle = tint(walls);
  picture.fillRect(17, height - 148, 13, 21);
  picture.fillRect(26, height - 159, 2.5, 8);
  picture.fillStyle = tint(roof);
  picture.beginPath();
  picture.moveTo(14.5, height - 147);
  picture.lineTo(23.5, height - 156);
  picture.lineTo(32.5, height - 147);
  picture.fill();
  picture.fillStyle = tint(nearHill);
  picture.beginPath();
  picture.moveTo(0, height);
  picture.lineTo(0, height - 130);
  picture.quadraticCurveTo(16, height - 122, 28, height - 134);
  picture.quadraticCurveTo(36, height - 140, width, height - 130);
  picture.lineTo(width, height);
  picture.fill();
  picture.fillStyle = tint(trees);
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
  picture.fillStyle = windows(nightShare(sky.elevation));
  for (const floor of [145, 138]) for (const window of [19.5, 24.7]) picture.fillRect(window, height - floor, 2.8, 3.6);
}

function drawStars(context: Picture, width: number, height: number, seconds: number, color: Color, brightness: number): void {
  for (const { x: across, y: down, size, pace, phase } of STARS) {
    const drift = seconds * (0.15 + pace * 0.5);
    const x = wrap(across * width + drift * 0.9, width);
    const y = wrap(down * height - drift * 2.2, height);
    context.fillStyle = css(color, brightness * (0.35 + 0.65 * Math.abs(Math.sin(seconds * 0.7 + phase))));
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

function drawClouds(context: Picture, width: number, height: number, seconds: number, color: Color, alpha: number): void {
  context.fillStyle = css(color, alpha);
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

function drawRain(context: Picture, width: number, height: number, seconds: number, color: Color, amount: number): void {
  context.strokeStyle = css(color, 0.62);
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
  const { stars, clouds, rain } = lookOf(sky);
  const backdrop = layer(paintBackdrop);
  const hills = layer(paintHills);
  const night = nightShare(elevation);
  const starlight = night * (1 - Math.min(0.75, greyness(scene) * 1.7));
  const isClear = scene.kind === 'clear';
  return function draw(seconds) {
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.drawImage(backdrop, 0, 0, width, height);
    if (starlight > 0) drawStars(context, width, height, seconds, stars, starlight);
    if (!isClear || night < 0.3) drawClouds(context, width, height, seconds, clouds.color, isClear ? clouds.clear : clouds.covered);
    if (scene.rain) drawRain(context, width, height, seconds, rain, scene.rain);
    if (scene.snow) drawSnow(context, width, height, seconds, scene.snow);
    context.drawImage(hills, 0, 0, width, height);
  };
}
