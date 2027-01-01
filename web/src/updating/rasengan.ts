import { EMBLEM_HEIGHT, EMBLEM_WIDTH, TURN, between, circle, clamp, drawingContext, ease, many, radialLight, shockwaves, type Draw, type Emblem } from './emblem.ts';

const X = EMBLEM_WIDTH / 2;
const Y = EMBLEM_HEIGHT / 2 + 6;
const WIND_LINES = 22;
const WIND_STEPS = 7;

type Color = [red: number, green: number, blue: number, alpha: number];

function mix(from: Color, to: Color, part: number): string {
  return `rgba(${from.map((value, index) => value + (to[index] - value) * part).join(', ')})`;
}

function prepare(canvas: HTMLCanvasElement): Draw {
  const c = drawingContext(canvas);
  const pixel = EMBLEM_WIDTH / canvas.width;
  const strands = many(46, () => ({
    angle: between(0, TURN), tilt: between(0, Math.PI), flat: between(0.18, 0.98), radius: between(0.45, 1.07),
    speed: between(1.6, 4.2) * (Math.random() < 0.2 ? -1 : 1), length: between(0.7, 2.2), width: between(0.6, 2.8),
  }));
  const wind = many(WIND_LINES, (index) => ({ angle: (index + Math.random()) * TURN / WIND_LINES, start: Math.random(), speed: between(0.35, 0.85), width: between(0.5, 1.8) }));
  const sparks = many(300, () => ({
    angle: between(0, TURN), reach: between(0.5, 2.3), start: between(0.15, 0.95),
    width: between(0.8, 4), length: between(8, 40), bright: between(0.35, 1),
  }));

  function drawWind(seconds: number, radius: number): void {
    for (const line of wind) {
      const progress = (line.start + seconds * line.speed) % 1;
      c.strokeStyle = `rgba(150, 215, 255, ${1.65 * progress * (1 - progress)})`;
      c.lineWidth = 2.6 * line.width + 1.1 * pixel * window.devicePixelRatio;
      c.beginPath();
      for (let step = 0; step < WIND_STEPS; step += 1) {
        const at = progress - step * 0.018;
        const distance = radius * 0.9 + (1 - at) ** 2 * 120;
        const angle = line.angle + at * 3.4 + seconds * 0.5;
        c.lineTo(X + Math.cos(angle) * distance, Y + Math.sin(angle) * distance * 0.92);
      }
      c.stroke();
    }
  }

  function drawStrands(seconds: number, radius: number, speed: number, width: number, color: string): void {
    c.strokeStyle = color;
    c.lineCap = 'round';
    for (const strand of strands) {
      const angle = strand.angle + seconds * strand.speed * speed;
      c.save();
      c.translate(X, Y);
      c.rotate(strand.tilt + seconds * 0.35);
      c.scale(1, strand.flat);
      c.lineWidth = strand.width * width;
      c.beginPath();
      c.arc(0, 0, radius * strand.radius, angle, angle + strand.length);
      c.stroke();
      c.restore();
    }
  }

  // The ball breaks into sparks that fly past the edges of the window, in a blue light.
  function drawBurst(radius: number, flown: number, thin: number): void {
    const wide = Math.min(EMBLEM_HEIGHT / 2 - 7, radius * (1 + 0.9 * flown));
    c.fillStyle = radialLight(c, X, Y, wide * 0.75 * flown, wide,
      [[0, 'rgba(30, 110, 255, 0)'], [0.45, `rgba(40, 130, 255, ${0.55 * (1 - flown) ** 0.7})`], [1, 'rgba(20, 80, 220, 0)']]);
    c.fillRect(0, 0, EMBLEM_WIDTH, EMBLEM_HEIGHT);
    const out = 1 - (1 - flown) ** 2.2;
    const strength = Math.min(1, flown * 6) * (1 - flown) ** 0.5;
    for (const { angle, reach, start, width, length, bright } of sparks) {
      const head = radius * (start + out * reach);
      const tail = Math.max(radius * start * 0.6, head - length * (0.4 + out));
      const turned = angle + out * 0.5;
      c.strokeStyle = `rgba(${90 + 80 * bright}, ${175 + 50 * bright}, 255, ${bright * strength})`;
      c.lineWidth = width * thin;
      c.beginPath();
      c.moveTo(X + Math.cos(turned - 0.1) * tail, Y + Math.sin(turned - 0.1) * tail);
      c.lineTo(X + Math.cos(turned) * head, Y + Math.sin(turned) * head);
      c.stroke();
    }
    c.strokeStyle = `rgba(90, 180, 255, ${(1 - flown) * 0.9})`;
    c.lineWidth = 3 * thin;
    circle(c, X, Y, radius * (1 + 1.4 * flown));
    c.stroke();
  }

  // Over the whole window a white core would be a flash, so it cools to blue and stays small before the ball bursts.
  return function draw({ seconds, part, finish, leaving }) {
    const done = clamp(finish / 0.9);
    const cool = ease(leaving / 0.45);
    const flown = clamp((leaving - 0.46) / 0.54);
    const body = 1 - ease(flown / 0.75);
    const opened = ease(flown / 0.3);
    const thin = 1 / (1 + 3 * leaving ** 3);
    const radius = (14 + 74 * ease(part) + 3 * Math.sin(seconds * 9) * part) * (1 - 0.12 * Math.sin(clamp(leaving / 0.42) * Math.PI));
    c.clearRect(0, 0, EMBLEM_WIDTH, EMBLEM_HEIGHT);
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = radialLight(c, X, Y, radius * 0.4, Math.min(radius * 2.1, EMBLEM_HEIGHT / 2 - 7),
      [[0, `rgba(45, 140, 255, ${0.55 * body * (1 - 0.6 * cool)})`], [0.5, `rgba(25, 95, 230, ${0.2 * body})`], [1, 'rgba(10, 50, 160, 0)']]);
    c.fillRect(0, 0, EMBLEM_WIDTH, EMBLEM_HEIGHT);
    if (part < 1) drawWind(seconds, radius);
    c.fillStyle = radialLight(c, X, Y, 0, radius, [
      [0, mix([235, 252, 255, 1], [30, 110, 215, 0.55 * body], cool)], [0.25, mix([120, 210, 255, 0.85], [24, 95, 215, 0.5 * body], cool)],
      [0.62, mix([35, 125, 245, 0.6], [22, 90, 225, 0.48 * body], cool)], [0.93, mix([25, 90, 220, 0.5], [22, 88, 215, 0.45 * body], cool)],
      [1, mix([140, 220, 255, 0.75], [90, 180, 255, 0.6 * body], cool)]]);
    circle(c, X, Y, radius);
    c.fill();
    const left = (1 - flown) ** 1.3;
    drawStrands(seconds, radius * (1 + 1.1 * flown), 1 + done * 2, (0.5 + radius / 90) * thin, mix([215, 244, 255, 0.42 * left], [120, 200, 255, 0.5 * left], cool));
    c.fillStyle = radialLight(c, X, Y, 0, radius * 0.5 / (1 + 9 * leaving ** 2.6) * (1 + 2 * opened),
      [[0, `rgba(255, 255, 255, ${(1 - 0.35 * cool) * (1 - opened)})`], [1, 'rgba(190, 235, 255, 0)']]);
    c.fillRect(X - radius, Y - radius, radius * 2, radius * 2);
    if (flown > 0 && flown < 1) drawBurst(radius, flown, thin);
    shockwaves(c, X, Y, radius, '170, 225, 255', [done / 0.8, (done - 0.18) / 0.8]);
    c.globalCompositeOperation = 'source-over';
  };
}

export const rasengan: Emblem = {
  prepare,
  ending: { stay: 1.7, grow: 1.5, easing: 'cubic-bezier(0.45, 0, 0.8, 0.4)', steps: 1, view: (from, full, at) => (at ? { ...full, scale: full.scale * 2.6, opacity: 0 } : from) },
};
