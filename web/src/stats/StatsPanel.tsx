import { useEffect, useRef, useState, type ReactElement } from 'react';
import { CloseButton } from '../preview/CloseButton.tsx';
import { isHigh, speed, words, type Numbers, type Pressure, type Sample } from './stats.ts';
import './stats.css';

const SPAN_MS = 60_000;
// The newest reading waits behind the right edge until the next one is there, so the line never ends early.
const LEAD_MS = 1300;
// Wide enough for the part that is still to come.
const OVERHANG = 1.05;
// Room for the glow above a full line.
const HEADROOM = 8;
const COLORS = { cpu: '#22d3ff', ram: '#22c06a', gpu: '#c77dff', up: '#ff7a1a', down: '#7d8fff' };
const HIGH_COLOR = '#ff4d52';
const METERS = [{ key: 'cpu', name: 'CPU' }, { key: 'ram', name: 'RAM' }, { key: 'gpu', name: 'GPU' }] as const;

// Network speeds differ by a million times, so their height is logarithmic.
function part(key: keyof Numbers, value: number): number {
  const height = key === 'up' || key === 'down' ? (Math.log10(Math.max(1, value)) - 2.5) / 5.3 : value / 100;
  return Math.min(1, Math.max(0.03, height));
}

function drawLine(context: CanvasRenderingContext2D, samples: Sample[], key: keyof Numbers, color: string, width: number, height: number): void {
  const points = samples.map((sample) => ({ x: width * (1 - (Date.now() - LEAD_MS - sample.at) / SPAN_MS), y: height - part(key, sample[key]) * (height - HEADROOM) }));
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
  context.lineTo(points[points.length - 1].x, height);
  context.lineTo(points[0].x, height);
  const fill = context.createLinearGradient(0, HEADROOM, 0, height);
  fill.addColorStop(0, `${color}88`);
  fill.addColorStop(1, `${color}08`);
  context.fillStyle = fill;
  context.fill();
}

// Drawn once for each reading and then only moved, so the graphs hardly show up in their own GPU number.
function Graph({ samples, metric, color = COLORS[metric] }: { samples: Sample[]; metric: keyof Numbers; color?: string }): ReactElement {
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
    drawLine(context, samples, metric, color, width, height);
    const glide = canvas.animate({ transform: ['none', `translateX(-${width}px)`] }, SPAN_MS);
    return () => glide.cancel();
  }, [samples, metric, color]);
  return <canvas ref={ref} style={{ width: `${100 * OVERHANG}%` }} aria-hidden="true" />;
}

// While all is calm, a light runs along a line that stays.
function Heartbeat({ level }: { level: Pressure['level'] }): ReactElement {
  const line = 'M1 9.5h7l2-3 3 8.5 3.5-13 3 9.5 1.5-2H31';
  return <svg className="heartbeat" viewBox="0 0 32 18" aria-hidden="true">{level === 0 && <path d={line} opacity="0.45" />}<path className="heartbeat-moves" d={line} pathLength="1" /></svg>;
}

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
      <header data-level={pressure.level}>
        <h1>{title}</h1><Heartbeat level={pressure.level} /><p>{hint}</p>
        <CloseButton onClick={() => window.close()} />
      </header>
      {METERS.map(({ key, name }) => {
        const high = now && isHigh(now[key]);
        return <section key={key} data-high={high ? '' : undefined}><h2>{name}</h2><strong>{now ? `${Math.round(now[key])}%` : '–'}</strong><Graph samples={samples} metric={key} color={high ? HIGH_COLOR : undefined} /></section>;
      })}
      <section className="stats-network">
        <h2>Network</h2>
        {(['up', 'down'] as const).map((key) => {
          const [amount, unit] = speed(now?.[key] ?? 0);
          return <div key={key}><strong data-way={key} aria-label={`${key === 'up' ? 'Upload' : 'Download'} ${amount} ${unit}`}>{key === 'up' ? '↑' : '↓'} {amount} <small>{unit}</small></strong><Graph samples={samples} metric={key} /></div>;
        })}
      </section>
    </main>
  );
}
