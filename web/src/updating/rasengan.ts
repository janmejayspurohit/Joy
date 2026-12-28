import { EMBLEM_HEIGHT, EMBLEM_WIDTH, TURN, between, circle, clamp, drawingContext, ease, many, radialLight, shockwaves, type Draw, type Emblem } from './emblem.ts';

const X = EMBLEM_WIDTH / 2;
const Y = EMBLEM_HEIGHT / 2 + 6;
const WIND_STEPS = 7;

function prepare(canvas: HTMLCanvasElement): Draw {
  const c = drawingContext(canvas);
  const strands = many(46, () => ({
    angle: between(0, TURN), tilt: between(0, Math.PI), flat: between(0.18, 0.98), radius: between(0.45, 1.07),
    speed: between(1.6, 4.2) * (Math.random() < 0.2 ? -1 : 1), length: between(0.7, 2.2), width: between(0.6, 2.8),
  }));
  const wind = many(70, () => ({ angle: between(0, TURN), start: Math.random(), speed: between(0.35, 0.85), width: between(0.5, 1.8) }));

  function drawWind(seconds: number, radius: number): void {
    for (const line of wind) {
      const progress = (line.start + seconds * line.speed) % 1;
      c.strokeStyle = `rgba(150, 215, 255, ${1.65 * progress * (1 - progress)})`;
      c.lineWidth = line.width;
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

  function drawStrands(seconds: number, radius: number, speed: number): void {
    c.strokeStyle = 'rgba(215, 244, 255, 0.42)';
    c.lineCap = 'round';
    for (const strand of strands) {
      const angle = strand.angle + seconds * strand.speed * speed;
      c.save();
      c.translate(X, Y);
      c.rotate(strand.tilt + seconds * 0.35);
      c.scale(1, strand.flat);
      c.lineWidth = strand.width * (0.5 + radius / 90);
      c.beginPath();
      c.arc(0, 0, radius * strand.radius, angle, angle + strand.length);
      c.stroke();
      c.restore();
    }
  }

  return function draw({ seconds, part, finish }) {
    const done = clamp(finish / 0.9);
    const radius = 14 + 74 * ease(part) + 3 * Math.sin(seconds * 9) * part;
    c.clearRect(0, 0, EMBLEM_WIDTH, EMBLEM_HEIGHT);
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = radialLight(c, X, Y, radius * 0.4, Math.min(radius * 2.1, EMBLEM_HEIGHT / 2 - 7),
      [[0, 'rgba(45, 140, 255, 0.55)'], [0.5, 'rgba(25, 95, 230, 0.2)'], [1, 'rgba(10, 50, 160, 0)']]);
    c.fillRect(0, 0, EMBLEM_WIDTH, EMBLEM_HEIGHT);
    if (part < 1) drawWind(seconds, radius);
    c.fillStyle = radialLight(c, X, Y, 0, radius, [[0, 'rgb(235, 252, 255)'], [0.25, 'rgba(120, 210, 255, 0.85)'],
      [0.62, 'rgba(35, 125, 245, 0.6)'], [0.93, 'rgba(25, 90, 220, 0.5)'], [1, 'rgba(140, 220, 255, 0.75)']]);
    circle(c, X, Y, radius);
    c.fill();
    drawStrands(seconds, radius, 1 + done * 2);
    c.fillStyle = radialLight(c, X, Y, 0, radius * 0.5, [[0, '#fff'], [1, 'rgba(190, 235, 255, 0)']]);
    c.fillRect(X - radius, Y - radius, radius * 2, radius * 2);
    shockwaves(c, X, Y, radius, '170, 225, 255', [done / 0.8, (done - 0.18) / 0.8]);
    c.globalCompositeOperation = 'source-over';
  };
}

export const rasengan: Emblem = { finishSeconds: 1.3, prepare };
