import { useEffect, useRef, type ReactElement } from 'react';
import { core } from '../client.ts';
import { watchSight } from '../sight.ts';
import { StrikeClock } from './strikes.ts';
import './art.css';

const FRAME_MS = 1000 / 15;
const SCENE = 110;
const CANVAS = 84;
const CENTER = SCENE / 2;
const RADIUS = 31;
const LANES = 8;
const BOLTS = LANES * 2;
const SEGMENTS = 16;
const HEADING = -Math.PI / 7;
const TILT = Math.PI / 36;
const BREATH_MS = 2600;
const SPARK_SCALE = 2.25;
const GLOW = '#ffa431';
const CORE = '#ffe3a1';
const SPARK_COLORS = [
  { trail: '#e22431', tip: '#ff6b72' },
  { trail: '#4169e1', tip: '#92afff' },
  { trail: '#f3f6ff', tip: '#ffffff' },
  { trail: '#4b0082', tip: '#9d79e8' },
  { trail: '#ffbd65', tip: '#ffe39f' },
];

type ArcPoint = { x: number; y: number; depth: number };
type Spark = { angle: number; born: number; lifetime: number; speed: number; drift: number; colors: typeof SPARK_COLORS[number] };
type Twinkle = { x: number; y: number; born: number; lifetime: number; size: number; rotation: number; color: string };

function emitSpark(now: number): Spark {
  return {
    angle: Math.random() * Math.PI * 2,
    born: now,
    lifetime: 240 + Math.random() * 190,
    speed: 27 + Math.random() * 12,
    drift: (Math.random() - 0.5) * 0.40,
    colors: SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)],
  };
}

function drawSpark(context: CanvasRenderingContext2D, spark: Spark, now: number): void {
  const progress = (now - spark.born) / spark.lifetime;
  const angle = spark.angle + spark.drift * progress;
  const x = Math.cos(angle);
  const y = Math.sin(angle);
  const width = 0.95 * SPARK_SCALE;
  const tail = RADIUS + width / 2 + spark.speed * (now - spark.born) / 1000;
  const tip = tail + (3.6 - progress * 2.25) * SPARK_SCALE;
  context.globalAlpha = (1 - progress) ** 1.45;
  context.lineWidth = width;
  context.strokeStyle = spark.colors.trail;
  context.beginPath();
  context.moveTo(CENTER + x * tail, CENTER + y * tail);
  context.lineTo(CENTER + x * tip, CENTER + y * tip);
  context.stroke();
  context.fillStyle = spark.colors.tip;
  context.beginPath();
  context.arc(CENTER + x * tip, CENTER + y * tip, (0.68 - progress * 0.38) * SPARK_SCALE, 0, Math.PI * 2);
  context.fill();
}

function emitTwinkle(now: number): Twinkle {
  const angle = Math.random() * Math.PI * 2;
  const radius = RADIUS + 2 + Math.random() * 14;
  return {
    x: CENTER + Math.cos(angle) * radius,
    y: CENTER + Math.sin(angle) * radius,
    born: now,
    lifetime: 380 + Math.random() * 260,
    size: 2.6 + Math.random() * 2.1,
    rotation: Math.random() * Math.PI / 2,
    color: Math.random() < 0.25 ? '#ffe39f' : '#f3f6ff',
  };
}

function drawTwinkle(context: CanvasRenderingContext2D, twinkle: Twinkle, now: number): void {
  const brightness = Math.sin((now - twinkle.born) / twinkle.lifetime * Math.PI);
  const size = twinkle.size * (0.65 + brightness * 0.35);
  context.globalAlpha = brightness * 0.9;
  context.fillStyle = twinkle.color;
  context.beginPath();
  for (let point = 0; point < 8; point += 1) {
    const angle = twinkle.rotation + point * Math.PI / 4;
    const radius = size * (point % 2 === 0 ? 1 : 0.28);
    context.lineTo(twinkle.x + Math.cos(angle) * radius, twinkle.y + Math.sin(angle) * radius);
  }
  context.fill();
}

function variation(seed: number): number {
  const value = Math.sin(seed * 74.37 + 17.861) * 834.97;
  return value - Math.floor(value);
}

function boltPoints(index: number, flowTime: number, bias: number): ArcPoint[] {
  const lane = index % LANES;
  const laneOffset = (lane - (LANES - 1) / 2) * 6.6;
  const radius = Math.sqrt(RADIUS ** 2 - laneOffset ** 2);
  const phase = flowTime * (35 + lane * 4.6) / radius + (variation(lane + 37) * 2 + Math.floor(index / LANES)) * Math.PI;
  const halfGap = 0.20 + bias * 0.08;
  const span = Math.PI - halfGap * 2;
  return Array.from({ length: SEGMENTS + 1 }, function point(_, step): ArcPoint {
    const angle = phase + halfGap + span * step / SEGMENTS;
    const along = radius * Math.cos(angle);
    const toward = radius * Math.sin(angle);
    const across = laneOffset * Math.cos(TILT) + toward * Math.sin(TILT);
    return {
      x: CENTER + along * Math.cos(HEADING) - across * Math.sin(HEADING),
      y: CENTER + along * Math.sin(HEADING) + across * Math.cos(HEADING),
      depth: toward * Math.cos(TILT) - laneOffset * Math.sin(TILT),
    };
  });
}

function drawBolt(context: CanvasRenderingContext2D, near: boolean, index: number, flowTime: number, flare: number): void {
  const bias = variation(index + 1);
  const pulse = (1 + Math.sin(index * 2.57)) / 2;
  const intensity = Math.min(1, 0.41 + 0.59 * pulse * pulse + flare * 0.48);
  const width = 0.82 + intensity * 0.41 + flare * 0.39;
  const points = boltPoints(index, flowTime, bias);
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a.depth + b.depth >= 0 !== near) continue;
    const taper = Math.max(0.33, 1.06 - i / points.length * 0.69);
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.lineWidth = width * taper * 3.1;
    context.strokeStyle = GLOW;
    context.globalAlpha = intensity * (near ? 0.30 : 0.18);
    context.stroke();
    context.lineWidth = width * taper;
    context.strokeStyle = CORE;
    context.globalAlpha = intensity * (near ? 0.98 : 0.72);
    context.stroke();
  }
}

// Returns a function that draws the next frame of the orb.
function createOrb(art: HTMLElement, context: CanvasRenderingContext2D): () => void {
  const strikes = new StrikeClock(performance.now());
  let lastFrame = performance.now();
  let flowTime = 0;
  let sparks: Spark[] = [];
  let nextSpark = 0;
  let twinkles: Twinkle[] = [];
  let nextTwinkle = 0;
  context.scale(CANVAS / SCENE, CANVAS / SCENE);
  context.lineCap = 'round';

  return function draw(): void {
    const now = performance.now();
    flowTime += Math.min(now - lastFrame, 100) / 1000;
    lastFrame = now;
    art.style.setProperty('--breath', String((1 - Math.cos(now / BREATH_MS * Math.PI)) / 2));

    const active = strikes.update(now);
    sparks = sparks.filter((spark) => now - spark.born < spark.lifetime);
    if (now >= nextSpark) {
      const count = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i += 1) sparks.push(emitSpark(now));
      nextSpark = now + 60 + Math.random() * 35;
    }
    twinkles = twinkles.filter((twinkle) => now - twinkle.born < twinkle.lifetime);
    if (now >= nextTwinkle) {
      twinkles.push(emitTwinkle(now));
      nextTwinkle = now + 125 + Math.random() * 135;
    }

    context.clearRect(0, 0, SCENE, SCENE);
    for (const near of [false, true]) {
      for (let i = 0; i < BOLTS; i += 1) {
        const strike = active.find(({ direction }) => Math.floor(direction) % LANES === i % LANES);
        const flare = strike ? Math.sin(strike.progress * Math.PI) * (strike.size === 'surge' ? 1.08 : 0.57) : 0;
        drawBolt(context, near, i, flowTime, flare);
      }
    }
    sparks.forEach((spark) => drawSpark(context, spark, now));
    twinkles.forEach((twinkle) => drawTwinkle(context, twinkle, now));
  };
}

// The orb has no clock of its own. It moves only when a terminal prints, so it shares that repaint instead of adding one.
export function OrbArt(): ReactElement {
  const art = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(function followOutput() {
    const context = canvas.current?.getContext('2d');
    if (!art.current || !context) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const draw = createOrb(art.current, context);
    const sight = watchSight(art.current);
    let next = 0;
    draw();
    const stop = core.onPty((message) => {
      const now = performance.now();
      if (message.ev !== 'data' || message.replay || now < next || still.matches || document.hidden || !sight.seen()) return;
      next = now + FRAME_MS;
      draw();
    });
    return function leave() {
      sight.stop();
      stop();
    };
  }, []);

  return <div className="orb-art" ref={art}><canvas ref={canvas} width={CANVAS} height={CANVAS} /></div>;
}
