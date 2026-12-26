import { useEffect, useRef, useState, type ReactElement } from 'react';
import { TERMINAL_METRICS_INTERVAL, type TerminalMetrics } from './terminalMetrics.ts';
import './terminalStatus.css';

const HISTORY_SIZE = 50;
const MIB = 1024 ** 2;
const GIB = MIB * 1024;
type Metric = 'cpu' | 'memory' | 'receive' | 'send';
type History = Record<Metric, (number | undefined)[]>;
const emptyHistory: History = { cpu: [], memory: [], receive: [], send: [] };
const MINIMUM_RANGE: Record<Metric, number> = { cpu: 5, memory: 64 * MIB, receive: 1000, send: 1000 };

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

function Sparkline({ values, minimumRange }: { values: (number | undefined)[]; minimumRange: number }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(function draw() {
    const canvas = ref.current;
    if (!canvas?.offsetWidth) return;
    const scaleFactor = window.devicePixelRatio;
    const width = Math.max(1, Math.round(canvas.clientWidth * scaleFactor));
    const height = Math.max(1, Math.round(canvas.clientHeight * scaleFactor));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.strokeStyle = getComputedStyle(canvas).color;
    context.lineWidth = scaleFactor;
    context.lineJoin = 'round';
    context.beginPath();
    let started = false;
    sparklineLevels(values, minimumRange).forEach((level, index) => {
      if (level === undefined) {
        started = false;
        return;
      }
      const slot = HISTORY_SIZE - values.length + index;
      const x = 1 + (width - 2) * slot / (HISTORY_SIZE - 1);
      const y = height - 1 - (height - 2) * level;
      if (started) context.lineTo(x, y);
      else context.moveTo(x, y);
      started = true;
    });
    context.stroke();
  }, [values, minimumRange]);
  return <canvas ref={ref} width={84} height={26} aria-hidden="true" />;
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
  const metrics: { id: Metric; label: string; name: string; value: string }[] = [
    { id: 'cpu', label: 'CPU', name: 'System CPU', value: cpu === undefined ? '—' : `${Math.round(cpu)}%` },
    { id: 'memory', label: 'RAM', name: 'Memory used', value: memory === undefined ? '—' : `${(memory / GIB).toFixed(1)} GiB` },
    { id: 'receive', label: '↓', name: 'Network receive rate', value: rate(network?.receive) },
    { id: 'send', label: '↑', name: 'Network send rate', value: rate(network?.send) },
  ];
  return (
    <section className="terminal-status" aria-labelledby="terminal-status-title">
      <h2 id="terminal-status-title" className="sr-only">System status</h2>
      {metrics.map(({ id, label, name, value }) => (
        <div className="terminal-metric" data-metric={id} key={id} title={`${name} ${value}`}>
          <span className="terminal-metric-label" aria-hidden="true">{label}</span>
          <span className="sr-only">{name}</span>
          <span>{value}</span>
          <Sparkline values={history[id]} minimumRange={MINIMUM_RANGE[id]} />
        </div>
      ))}
    </section>
  );
}
