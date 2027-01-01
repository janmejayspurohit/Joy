import { Fragment, useEffect, useRef, useState, type ReactElement } from 'react';
import type { Numbers } from '../stats/stats.ts';
import './terminalStatus.css';

const HISTORY_SIZE = 50;
const LINE_WIDTH = 2;
const NEON_BLUR = 4;
type Metric = Exclude<keyof Numbers, 'gpu'>;
const percent = (value: number): string => `${Math.round(value)}%`;
const SERIES: Record<Metric, { label: string; name: string; color: string; minimumRange: number; show: (value: number) => string; glow?: true }> = {
  cpu: { label: 'CPU', name: 'System CPU', color: '--accent', minimumRange: 5, show: percent },
  ram: { label: 'RAM', name: 'Memory used', color: '--memory', minimumRange: 0.1, show: percent },
  down: { label: '↓', name: 'Network receive rate', color: '--receive', minimumRange: 1000, show: rate },
  up: { label: '↑', name: 'Network send rate', color: '--send', minimumRange: 1000, show: rate, glow: true },
};
// In a pair the first series grows up and the second down, so uploads rise and downloads fall.
const GRAPHS: Metric[][] = [['cpu'], ['ram'], ['up', 'down']];

function rate(bytes: number): string {
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB/s`;
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} kB/s`;
  return `${Math.round(bytes)} B/s`;
}

function sparklineLevels(values: number[], minimumRange: number): number[] {
  const samples = values.toSorted((a, b) => a - b);
  const median = samples[Math.floor(samples.length / 2)];
  // Compress spikes while preserving small changes around the recent median.
  const project = (value: number): number => Math.atan((value - median) / minimumRange);
  const low = project(samples[0]);
  const high = project(samples[samples.length - 1]);
  const range = Math.max(1, high - low);
  const bottom = (low + high - range) / 2;
  return values.map((value) => (project(value) - bottom) / range);
}

// A negative reach draws the series downwards from its base.
function drawSeries(context: CanvasRenderingContext2D, levels: number[], color: string, width: number, base: number, reach: number, glow: [number, number]): void {
  const x = (index: number): number => 2 + (width - 8) * (HISTORY_SIZE - levels.length + index) / (HISTORY_SIZE - 1);
  const y = (level: number): number => base - Math.sign(reach) * LINE_WIDTH / 2 - reach * level;
  const tint = (percent: number): string => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
  const fill = context.createLinearGradient(0, base, 0, base - reach);
  fill.addColorStop(0, tint(glow[0]));
  fill.addColorStop(1, tint(glow[1]));
  context.strokeStyle = color;
  context.lineWidth = LINE_WIDTH;
  context.lineCap = 'round';
  const line = new Path2D();
  levels.forEach((level, index) => {
    if (index === 0) { line.moveTo(x(0), y(level)); return; }
    const middle = (x(index - 1) + x(index)) / 2;
    line.bezierCurveTo(middle, y(levels[index - 1]), middle, y(level), x(index), y(level));
  });
  const last = levels.length - 1;
  const area = new Path2D(line);
  area.lineTo(x(last), base);
  area.lineTo(x(0), base);
  context.fillStyle = fill;
  context.fill(area);
  context.stroke(line);
  for (const [radius, strength] of [[LINE_WIDTH / 2 + 2, 28], [LINE_WIDTH / 2 + 0.7, 100]]) {
    context.fillStyle = tint(strength);
    context.beginPath();
    context.arc(x(last), y(levels[last]), radius, 0, 2 * Math.PI);
    context.fill();
  }
}

function Graph({ metrics, history }: { metrics: Metric[]; history: Numbers[] }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(function draw() {
    const canvas = ref.current;
    if (!canvas?.offsetWidth || !history.length) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    const scaleFactor = window.devicePixelRatio;
    canvas.width = Math.round(width * scaleFactor);
    canvas.height = Math.round(height * scaleFactor);
    const context = canvas.getContext('2d', { colorSpace: 'display-p3' });
    if (!context) return;
    context.scale(scaleFactor, scaleFactor);
    const styles = getComputedStyle(canvas);
    const twin = metrics.length > 1;
    metrics.forEach((metric, index) => {
      const { color, minimumRange, glow: neon } = SERIES[metric];
      const direction = index ? -1 : 1;
      const base = twin ? height / 2 - direction / 2 : height;
      const reach = twin ? direction * (height / 2 - LINE_WIDTH - 2) : height - LINE_WIDTH - 2;
      // Half the height leaves little room for the fade, so it starts stronger.
      const glow: [number, number] = twin ? [22, 80] : [2, 55];
      const ink = styles.getPropertyValue(color);
      context.shadowColor = neon ? ink : 'transparent';
      context.shadowBlur = NEON_BLUR * scaleFactor;
      drawSeries(context, sparklineLevels(history.map((numbers) => numbers[metric]), minimumRange), ink, width, base, reach, glow);
    });
    context.shadowColor = 'transparent';
    if (twin) {
      context.fillStyle = styles.getPropertyValue('--grid');
      context.fillRect(0, height / 2 - 0.5, width, 1);
    }
  }, [metrics, history]);
  return <canvas ref={ref} aria-hidden="true" />;
}

/** The bar above the terminal, from the same readings as the menu bar. */
export function TerminalStatus(): ReactElement {
  const [history, setHistory] = useState<Numbers[]>([]);
  useEffect(function follow() {
    return window.joyStats?.onNumbers((numbers) => setHistory((known) => [...known.slice(1 - HISTORY_SIZE), numbers]));
  }, []);
  const now = history.at(-1);
  return (
    <section className="terminal-status" aria-labelledby="terminal-status-title">
      <h2 id="terminal-status-title" className="sr-only">System status</h2>
      {GRAPHS.map((metrics) => (
        <div className="terminal-metric" key={metrics[0]}>
          {metrics.map((id) => (
            <Fragment key={id}>
              <span className="terminal-metric-label" data-metric={id} aria-hidden="true">{SERIES[id].label}</span>
              <span className="sr-only">{SERIES[id].name}</span>
              <span>{now ? SERIES[id].show(now[id]) : '—'}</span>
            </Fragment>
          ))}
          <Graph metrics={metrics} history={history} />
        </div>
      ))}
    </section>
  );
}
