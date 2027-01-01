import { useEffect, useRef, useState, type ReactElement } from 'react';
import { CloseButton } from '../preview/CloseButton.tsx';
import { isHigh, speed, words, type Numbers, type Pressure, type Sample } from './stats.ts';
import './stats.css';

const SPAN_MS = 60_000;
// The newest reading waits behind the right edge until the next one is there, so the line never ends early.
const LEAD_MS = 1300;
// Wide enough for the part that is still to come.
const OVERHANG = 1.05;
const COLORS = { cpu: '#22d3ff', ram: '#22c06a', gpu: '#c77dff', up: '#ff7a1a', down: '#7d8fff' };
const HIGH_COLOR = '#ff4d52';
const METERS = [{ key: 'cpu', name: 'CPU' }, { key: 'ram', name: 'RAM' }, { key: 'gpu', name: 'GPU' }] as const;

// Network speeds differ by a million times, so their height is logarithmic.
function part(key: keyof Numbers, value: number): number {
  const height = key === 'up' || key === 'down' ? (Math.log10(Math.max(1, value)) - 2.5) / 5.3 : value / 100;
  return Math.min(1, Math.max(0.03, height));
}

type Area = { color: string; top: number; height: number; hanging?: boolean };

function drawLine(context: CanvasRenderingContext2D, samples: Sample[], key: keyof Numbers, width: number, { color, top, height, hanging }: Area): void {
  const points = samples.map((sample) => {
    const rise = part(key, sample[key]) * height;
    return { x: width * (1 - (Date.now() - LEAD_MS - sample.at) / SPAN_MS), y: hanging ? top + rise : top + height - rise };
  });
  const base = hanging ? top : top + height;
  context.beginPath();
  points.forEach(({ x, y }, i) => {
    if (i === 0) { context.moveTo(x, y); return; }
    const before = points[i - 1];
    const middle = (x + before.x) / 2;
    context.bezierCurveTo(middle, before.y, middle, y, x, y);
  });
  Object.assign(context, { strokeStyle: color, lineWidth: 2, shadowColor: color, shadowBlur: 9 * devicePixelRatio });
  context.stroke();
  context.shadowBlur = 0;
  context.lineTo(points[points.length - 1].x, base);
  context.lineTo(points[0].x, base);
  const fill = context.createLinearGradient(0, hanging ? top + height : top, 0, base);
  fill.addColorStop(0, `${color}88`);
  fill.addColorStop(1, `${color}08`);
  context.fillStyle = fill;
  context.fill();
}

// Drawn once for each reading and then only moved, so the graphs hardly show up in their own GPU number.
function Graph({ samples, metrics }: { samples: Sample[]; metrics: (keyof Numbers)[] }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(function draw() {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !samples.length) return undefined;
    const { clientWidth, clientHeight: height } = canvas;
    const width = clientWidth / OVERHANG;
    canvas.width = Math.round(clientWidth * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);
    context.scale(devicePixelRatio, devicePixelRatio);
    const areas: Area[] = metrics.length === 1 ? [{ color: isHigh(samples[samples.length - 1][metrics[0]]) ? HIGH_COLOR : COLORS[metrics[0]], top: 10, height: height - 10 }]
      : [{ color: COLORS.up, top: 4, height: height / 2 - 5 }, { color: COLORS.down, top: height / 2 + 1, height: height / 2 - 5, hanging: true }];
    metrics.forEach((key, i) => drawLine(context, samples, key, width, areas[i]));
    const glide = canvas.animate({ transform: ['none', `translateX(-${width}px)`] }, SPAN_MS);
    return () => glide.cancel();
  }, [samples, metrics]);
  return <canvas ref={ref} style={{ width: `${100 * OVERHANG}%` }} aria-hidden="true" />;
}

const SINGLE: Record<'cpu' | 'ram' | 'gpu', (keyof Numbers)[]> = { cpu: ['cpu'], ram: ['ram'], gpu: ['gpu'] };
const NETWORK: (keyof Numbers)[] = ['up', 'down'];

export function StatsPanel(): ReactElement {
  const [samples, setSamples] = useState<Sample[]>([]);
  const [pressure, setPressure] = useState<Pressure>({ level: 0 });
  useEffect(function follow() {
    const off = window.joyStats?.onSample(({ samples: added, pressure: next }) => {
      setPressure(next);
      // The first delivery is the whole history, and may repeat a reading that came just before it.
      const from = added[0]?.at ?? Infinity;
      setSamples((known) => [...known.filter(({ at }) => at < from && Date.now() - at < SPAN_MS + 10_000), ...added]);
    });
    window.joyStats?.ready();
    return off;
  }, []);
  const now = samples.at(-1);
  const [title, hint] = words(pressure);
  return (
    <main className="stats-panel" aria-label="This Mac">
      <header>
        <div><h1 data-level={pressure.level}>{title}</h1><p>{hint}</p></div>
        <CloseButton onClick={() => window.close()} />
      </header>
      {METERS.map(({ key, name }) => (
        <section key={key} data-high={now && isHigh(now[key]) ? '' : undefined}><h2>{name}</h2><strong>{now ? `${Math.round(now[key])}%` : '–'}</strong><Graph samples={samples} metrics={SINGLE[key]} /></section>
      ))}
      <section>
        <h2>Network</h2>
        {(['up', 'down'] as const).map((key) => {
          const [amount, unit] = speed(now?.[key] ?? 0);
          return <strong key={key} className="stats-speed" data-way={key} aria-label={`${key === 'up' ? 'Upload' : 'Download'} ${amount} ${unit}`}>{key === 'up' ? '↑' : '↓'} {amount} <small>{unit}</small></strong>;
        })}
        <Graph samples={samples} metrics={NETWORK} />
      </section>
    </main>
  );
}
