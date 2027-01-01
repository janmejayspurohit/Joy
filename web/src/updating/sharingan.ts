import { EMBLEM_HEIGHT, EMBLEM_WIDTH, TURN, between, circle, clamp, drawingContext, ease, many, radialLight, shockwaves, type Draw, type Emblem, type View } from './emblem.ts';
import { prepareIris } from './iris.ts';

const X = EMBLEM_WIDTH / 2;
const Y = EMBLEM_HEIGHT / 2 + 5;
const RADIUS = 92;
const RING = RADIUS + 5.5;
const INK = '#0a0203';
// The tomoe of shell/assets/sharingan.svg, drawn around 512, 512 in an iris of radius 292.
const TOMOE = new Path2D('M512 283C570 277 640 308 693.3 336.9C644 334 596 322 552.4 353.5A47 47 0 1 1 512 283Z');
const TOMOE_SCALE = RADIUS / 292;
const TOMOE_AT = [0.06, 0.36, 0.66];
const BLADE = new Path2D('M0 -20C-34 -24 -62 -58 -46 -92C-37 -80 -20 -75 2 -84C22 -92 44 -88 58 -74C38 -76 22 -68 15 -52C10 -40 16 -28 20 -10Z');
const MIST_LINES = 20;
const MIST_STEPS = 9;
const CHANGE_SECONDS = 2;
// So large that the black between the blades fills the window.
const DIVE = 6;
// The picture that grows goes on from the turn of the one it replaces.
let latestTurn = 0;

function prepare(canvas: HTMLCanvasElement): Draw {
  const c = drawingContext(canvas);
  const pixel = EMBLEM_WIDTH / canvas.width;
  const drawIris = prepareIris();
  const mist = many(MIST_LINES, (index) => ({ angle: (index + Math.random()) * TURN / MIST_LINES, start: Math.random(), speed: between(0.16, 0.42), width: between(0.6, 2.1), length: between(0.02, 0.05) }));
  let turn = latestTurn;

  // The eye opens and closes as a slit that widens past its own light.
  function clipToLids(open: number): void {
    if (open >= 1) return;
    const [width, height] = [70 + 75 * open + 160 * open ** 4, 300 * open ** 1.25 + 1.5];
    c.beginPath();
    c.moveTo(X - width, Y);
    c.quadraticCurveTo(X, Y - height, X + width, Y);
    c.quadraticCurveTo(X, Y + height, X - width, Y);
    c.clip();
  }

  function drawMist(seconds: number, part: number): void {
    c.lineCap = 'round';
    for (const line of mist) {
      const progress = (line.start + seconds * line.speed) % 1;
      c.lineWidth = 2.6 * line.width + 1.1 * pixel * window.devicePixelRatio;
      c.strokeStyle = `rgba(255, ${50 + 60 * progress}, ${50 + 30 * progress}, ${1.35 * progress * (1 - progress) * (0.4 + 0.6 * part)})`;
      c.beginPath();
      for (let step = 0; step < MIST_STEPS; step += 1) {
        const at = Math.max(0, progress - step * line.length);
        const distance = RADIUS * 1.02 + (1 - at) ** 2 * 92;
        const angle = line.angle + at * 2.6 + seconds * 0.3;
        c.lineTo(X + Math.cos(angle) * distance, Y + Math.sin(angle) * distance * 0.94);
      }
      c.stroke();
    }
  }

  // A tomoe leaves the pupil like ink and spirals out to its place.
  function drawTomoe(index: number, part: number, sharp: boolean): void {
    const grown = clamp((part - TOMOE_AT[index]) / 0.075);
    if (!grown) return;
    const out = 1 - (1 - grown) ** 3;
    c.save();
    c.rotate(index * TURN / 3 - (1 - out) * 2.4);
    c.scale(TOMOE_SCALE * (0.2 + 0.8 * out), TOMOE_SCALE * (0.2 + 0.8 * out));
    c.translate(-512, -512);
    if (sharp && grown < 1) {
      c.shadowColor = '#ff5040';
      c.shadowBlur = 13 / pixel * (1 - grown);
    }
    c.fill(TOMOE);
    c.restore();
  }

  function drawBlade(index: number, changed: number): void {
    const scale = RADIUS / 100 * (0.7 + 0.3 * changed);
    c.save();
    c.rotate(index * TURN / 3);
    c.scale(scale, scale);
    c.fill(BLADE);
    c.restore();
  }

  // Fading copies behind each mark make a fast turn look like one.
  function drawMarks(part: number, changed: number, speed: number): void {
    const copies = Math.min(11, Math.floor(speed * 1.5));
    c.fillStyle = INK;
    for (let copy = copies; copy >= 0; copy -= 1) {
      const strength = copy ? 0.34 * (1 - copy / (copies + 1)) : 1;
      c.save();
      c.rotate(turn - copy * speed * 0.0085);
      for (let index = 0; index < 3; index += 1) {
        c.globalAlpha = strength * (1 - changed);
        if (changed < 1) drawTomoe(index, part, !copy);
        c.globalAlpha = strength * changed;
        if (changed > 0) drawBlade(index, changed);
      }
      c.restore();
    }
  }

  function drawPupil(seconds: number, changed: number, flash: number, leaving: number): void {
    c.fillStyle = INK;
    circle(c, 0, 0, RADIUS * (0.205 + 0.014 * Math.sin(seconds * 3.4) + 0.045 * changed + 0.03 * flash * (1 - changed)));
    c.fill();
    c.fillStyle = `rgba(226, 20, 32, ${changed * (1 - ease(leaving / 0.6))})`;
    circle(c, 0, 0, RADIUS * 0.085 * changed);
    c.fill();
  }

  function drawRim(part: number): void {
    c.fillStyle = radialLight(c, 0, 0, RADIUS * 0.78, RADIUS, [[0, 'rgba(20, 0, 4, 0)'], [1, 'rgba(12, 0, 3, 0.75)']]);
    circle(c, 0, 0, RADIUS);
    c.fill();
    c.strokeStyle = '#080102';
    c.lineWidth = 7;
    c.stroke();
    c.strokeStyle = 'rgba(255, 60, 60, 0.16)';
    c.lineWidth = 1.6;
    circle(c, 0, 0, RING);
    c.stroke();
    if (!part) return;
    c.save();
    c.shadowColor = '#ff2b34';
    c.shadowBlur = 5 / pixel;
    c.lineCap = 'round';
    c.strokeStyle = '#ff5a55';
    c.lineWidth = 2.2;
    c.beginPath();
    c.arc(0, 0, RING, -TURN / 4, TURN * (part - 0.25));
    c.stroke();
    c.restore();
  }

  function drawShine(): void {
    c.save();
    circle(c, 0, 0, RADIUS - 5);
    c.clip();
    c.scale(1, 0.55);
    c.fillStyle = radialLight(c, 0, -RADIUS * 1.25, 0, RADIUS * 0.62, [[0, 'rgba(255, 205, 198, 0.3)'], [0.55, 'rgba(255, 190, 182, 0.11)'], [1, 'rgba(255, 180, 170, 0)']]);
    c.fillRect(-RADIUS, -RADIUS * 2, RADIUS * 2, RADIUS * 2);
    c.restore();
  }

  function drawSlit(strength: number): void {
    const light = c.createLinearGradient(X - 130, 0, X + 130, 0);
    light.addColorStop(0, 'rgba(255, 40, 40, 0)');
    light.addColorStop(0.5, `rgba(255, 150, 130, ${strength})`);
    light.addColorStop(1, 'rgba(255, 40, 40, 0)');
    c.fillStyle = light;
    c.fillRect(X - 130, Y - 1.5, 260, 3);
  }

  // The light fades out before the top and bottom of the canvas.
  function fadeEdges(): void {
    const mask = c.createLinearGradient(0, 0, 0, EMBLEM_HEIGHT);
    for (const [at, alpha] of [[0, 0], [0.1, 1], [0.86, 1], [1, 0]]) mask.addColorStop(at, `rgba(0, 0, 0, ${alpha})`);
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = mask;
    c.fillRect(0, 0, EMBLEM_WIDTH, EMBLEM_HEIGHT);
    c.globalCompositeOperation = 'source-over';
  }

  return function draw({ seconds, step, part, rush, finish, leaving }) {
    const done = clamp(finish / CHANGE_SECONDS);
    // It slows down all the way while it grows, and stands still only once the window is black.
    const speed = (0.45 + 2.4 * rush * (1 - clamp(done * 3)) + 17.5 * ease(finish / 0.6)) * (1 - ease(leaving / 0.9));
    turn += speed * step;
    latestTurn = turn;
    const open = ease((seconds - 0.1) / 0.75);
    const changed = ease((done - 0.16) / 0.2);
    const marked = TOMOE_AT.map((at) => (part - at) / 0.05).find((since) => since > 0.6 && since < 4);
    const flash = Math.max(marked === undefined ? 0 : 0.55 * (4 - marked) / 3.4, 1.25 * Math.sin(clamp((done - 0.08) / 0.45) * Math.PI));
    c.clearRect(0, 0, EMBLEM_WIDTH, EMBLEM_HEIGHT);
    if (open <= 0) return;

    c.save();
    clipToLids(open);
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = radialLight(c, X, Y, RADIUS * 0.85, EMBLEM_HEIGHT / 2 - 8, [
      [0, `rgba(255, 28, 40, ${0.26 + 0.34 * part + 0.35 * flash + 0.12 * (0.5 + 0.5 * Math.sin(seconds * 3.4)) ** 4})`],
      [0.45, `rgba(200, 8, 24, ${0.08 + 0.15 * part + 0.18 * flash})`], [1, 'rgba(120, 0, 10, 0)']]);
    c.fillRect(0, 0, EMBLEM_WIDTH, EMBLEM_HEIGHT);
    if (part < 1) drawMist(seconds, part);
    c.globalCompositeOperation = 'source-over';
    drawIris(c, X, Y, RADIUS, { seconds, part, flash, turn });

    c.save();
    c.translate(X, Y);
    c.strokeStyle = `rgba(18, 0, 3, ${0.8 * (1 - changed)})`;
    c.lineWidth = 2.6;
    circle(c, 0, 0, RADIUS * 0.624);
    c.stroke();
    drawMarks(part, changed, speed);
    drawPupil(seconds, changed, flash, leaving);
    drawRim(part);
    drawShine();
    c.restore();

    c.globalCompositeOperation = 'lighter';
    shockwaves(c, X, Y, RADIUS + 6, '255, 70, 64', [(done - 0.2) / 0.42, (done - 0.32) / 0.42]);
    if (open < 0.35) drawSlit(1 - open / 0.35);
    c.restore();
    fadeEdges();
  };
}

// After a soft start it grows by the same share at every moment, which looks like one steady dive into the middle of the eye.
function dive(from: View, full: View, at: number): View {
  const scale = from.scale * (full.scale * DIVE / from.scale) ** (at ** 1.7);
  const moved = ease(at / 0.6);
  return {
    x: from.x + (full.x - from.x) * moved,
    y: from.y + (full.y - from.y - (Y - EMBLEM_HEIGHT / 2) * scale) * moved,
    scale,
    opacity: 1 - ease((at - 0.68) / 0.27),
  };
}

export const sharingan: Emblem = { prepare, ending: { stay: 0.75, grow: 2.45, easing: 'linear', steps: 40, view: dive } };
