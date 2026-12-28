import { Fragment, useEffect, useRef, useState, type ReactElement } from 'react';
import { TERMINAL_METRICS_INTERVAL, type TerminalMetrics } from './terminalMetrics.ts';
import './terminalStatus.css';

const HISTORY_SIZE = 50;
const LINE_WIDTH = 2;
const NEON_BLUR = 4;
const MIB = 1024 ** 2;
const GIB = MIB * 1024;
type Metric = 'cpu' | 'memory' | 'receive' | 'send';
type History = Record<Metric, (number | undefined)[]>;
const emptyHistory: History = { cpu: [], memory: [], receive: [], send: [] };
const SERIES: Record<Metric, { label: string; name: string; color: string; minimumRange: number; glow?: true }> = {
  cpu: { label: 'CPU', name: 'System CPU', color: '--accent', minimumRange: 5 },
  memory: { label: 'RAM', name: 'Memory used', color: '--memory', minimumRange: 64 * MIB },
  receive: { label: '↓', name: 'Network receive rate', color: '--receive', minimumRange: 1000 },
  send: { label: '↑', name: 'Network send rate', color: '--send', minimumRange: 1000, glow: true },
};
// In a pair the first series grows up and the second down, so uploads rise and downloads fall.
const GRAPHS: Metric[][] = [['cpu'], ['memory'], ['send', 'receive']];

function append(values: (number | undefined)[], value: number | undefined): (number | undefined)[] {
  return [...values.slice(1 - HISTORY_SIZE), value];
}

function rate(bytes: number | undefined): string {
  if (bytes === undefined) return '—';
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB/s`;
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} kB/s`;
  return `${Math.round(bytes)} B/s`;
}

function sparklineLevels(values: (number | undefined)[], minimumRange: number): (number | undefined)[] {
  const samples = values.filter((value): value is number => value !== undefined && Number.isFinite(value)).sort((a, b) => a - b);
  if (samples.length === 0) return values.map(() => undefined);
  const median = samples[Math.floor(samples.length / 2)];
  // Compress spikes while preserving small changes around the recent median.
  const project = (value: number): number => Math.atan((value - median) / minimumRange);
  const low = project(samples[0]);
  const high = project(samples[samples.length - 1]);
  const range = Math.max(1, high - low);
  const bottom = (low + high - range) / 2;
  return values.map((value) => value !== undefined && Number.isFinite(value) ? (project(value) - bottom) / range : undefined);
}

// A negative reach draws the series downwards from its base.
function drawSeries(context: CanvasRenderingContext2D, levels: (number | undefined)[], color: string, width: number, base: number, reach: number, glow: [number, number]): void {
  const x = (index: number): number => 2 + (width - 8) * (HISTORY_SIZE - levels.length + index) / (HISTORY_SIZE - 1);
  const y = (level: number): number => base - Math.sign(reach) * LINE_WIDTH / 2 - reach * level;
  const tint = (percent: number): string => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
  const fill = context.createLinearGradient(0, base, 0, base - reach);
  fill.addColorStop(0, tint(glow[0]));
  fill.addColorStop(1, tint(glow[1]));
  context.strokeStyle = color;
  context.lineWidth = LINE_WIDTH;
  context.lineCap = 'round';
  let line = new Path2D();
  let start = 0;
  levels.forEach((level, index) => {
    if (level === undefined) {
      context.fillStyle = tint(35);
      context.fillRect(x(index) - 1, base - 1, 2, 1);
      return;
    }
    const previous = levels[index - 1];
    if (previous === undefined) {
      line = new Path2D();
      line.moveTo(x(index), y(level));
      start = index;
    } else {
      const middle = (x(index - 1) + x(index)) / 2;
      line.bezierCurveTo(middle, y(previous), middle, y(level), x(index), y(level));
    }
    if (levels[index + 1] !== undefined) return;
    const area = new Path2D(line);
    area.lineTo(x(index), base);
    area.lineTo(x(start), base);
    context.fillStyle = fill;
    context.fill(area);
    context.stroke(line);
  });
  const latest = levels[levels.length - 1];
  if (latest === undefined) return;
  for (const [radius, percent] of [[LINE_WIDTH / 2 + 2, 28], [LINE_WIDTH / 2 + 0.7, 100]]) {
    context.fillStyle = tint(percent);
    context.beginPath();
    context.arc(x(levels.length - 1), y(latest), radius, 0, 2 * Math.PI);
    context.fill();
  }
}

function Graph({ metrics, history }: { metrics: Metric[]; history: History }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(function draw() {
    const canvas = ref.current;
    if (!canvas?.offsetWidth) return;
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
      drawSeries(context, sparklineLevels(history[metric], minimumRange), ink, width, base, reach, glow);
    });
    context.shadowColor = 'transparent';
    if (twin) {
      context.fillStyle = styles.getPropertyValue('--grid');
      context.fillRect(0, height / 2 - 0.5, width, 1);
    }
  }, [metrics, history]);
  return <canvas ref={ref} aria-hidden="true" />;
}

type Props = { read: () => Promise<TerminalMetrics | undefined> };

export function TerminalStatus({ read }: Props): ReactElement {
  const [sample, setSample] = useState<TerminalMetrics>();
  const [history, setHistory] = useState(emptyHistory);
  useEffect(function loadMetrics() {
    let timer: number | undefined;
    let reading = false;
    let stopped = false;

    async function poll(): Promise<void> {
      if (reading || stopped || document.hidden) return;
      reading = true;
      try {
        const next = await read();
        if (next && !stopped && !document.hidden) {
          setSample(next);
          setHistory((previous) => ({
            cpu: append(previous.cpu, next.cpu),
            memory: append(previous.memory, next.memory),
            receive: append(previous.receive, next.network?.receive),
            send: append(previous.send, next.network?.send),
          }));
        }
      } finally {
        reading = false;
        if (!stopped && !document.hidden) timer = window.setTimeout(refresh, TERMINAL_METRICS_INTERVAL);
      }
    }

    function refresh(): void {
      window.clearTimeout(timer);
      void poll().catch(() => undefined);
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [read]);

  const { cpu, memory, network } = sample ?? {};
  const values: Record<Metric, string> = {
    cpu: cpu === undefined ? '—' : `${Math.round(cpu)}%`,
    memory: memory === undefined ? '—' : `${(memory / GIB).toFixed(1)} GB`,
    receive: rate(network?.receive),
    send: rate(network?.send),
  };
  return (
    <section className="terminal-status" aria-labelledby="terminal-status-title">
      <h2 id="terminal-status-title" className="sr-only">System status</h2>
      {GRAPHS.map((metrics) => (
        <div className="terminal-metric" key={metrics[0]} title={metrics.map((id) => `${SERIES[id].name} ${values[id]}`).join(', ')}>
          {metrics.map((id) => (
            <Fragment key={id}>
              <span className="terminal-metric-label" data-metric={id} aria-hidden="true">{SERIES[id].label}</span>
              <span className="sr-only">{SERIES[id].name}</span>
              <span>{values[id]}</span>
            </Fragment>
          ))}
          <Graph metrics={metrics} history={history} />
        </div>
      ))}
    </section>
  );
}
