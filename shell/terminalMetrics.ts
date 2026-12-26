import { execFile } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import { promisify } from 'node:util';
import { TERMINAL_METRICS_INTERVAL, type TerminalMetrics } from '../web/src/terminals/terminalMetrics.ts';

const run = promisify(execFile);
type Traffic = { receive: number; send: number };
type Sample = { at: number; idle: number; total: number; network: Map<string, Traffic> };
let lastSample: Sample | undefined;
let lastRead: { at: number; result: Promise<TerminalMetrics> } | undefined;

export function memoryUsed(output: string): number | undefined {
  const size = Number(output.match(/page size of (\d+) bytes/)?.[1]);
  const [anonymous, wired, compressed, purgeable] = ['Anonymous pages', 'Pages wired down', 'Pages occupied by compressor', 'Pages purgeable']
    .map((name) => Number(output.match(new RegExp('^' + name + ':\\s+(\\d+)\\.', 'm'))?.[1]));
  if (![size, anonymous, wired, compressed, purgeable].every(Number.isFinite)) return undefined;
  return Math.max(0, anonymous + wired + compressed - purgeable) * size;
}

export function interfaceCounters(output: string): Map<string, Traffic> {
  const result = new Map<string, Traffic>();
  for (const line of output.split('\n')) {
    const fields = line.trim().split(/\s+/);
    const [name, , range] = fields;
    // Count physical Ethernet/Wi-Fi traffic once, including traffic carried by a VPN.
    if (!/^en\d+$/.test(name) || !range?.startsWith('<Link#')) continue;
    const receive = Number(fields.at(-5));
    const send = Number(fields.at(-2));
    if (Number.isSafeInteger(receive) && Number.isSafeInteger(send)) result.set(name, { receive, send });
  }
  return result;
}

function networkRate(previous: Sample, current: Sample): Traffic | undefined {
  const seconds = (current.at - previous.at) / 1000;
  if (!current.network.size || !previous.network.size || seconds <= 0) return undefined;
  const result = { receive: 0, send: 0 };
  for (const [name, next] of current.network) {
    const before = previous.network.get(name);
    if (!before) continue;
    result.receive += Math.max(next.receive - before.receive, 0) / seconds;
    result.send += Math.max(next.send - before.send, 0) / seconds;
  }
  return result;
}

async function sampleTerminalMetrics(at: number): Promise<TerminalMetrics> {
  const { idle, total } = cpus().reduce((sum, { times }) => ({
    idle: sum.idle + times.idle,
    total: sum.total + times.user + times.nice + times.sys + times.idle + times.irq,
  }), { idle: 0, total: 0 });
  const previous = lastSample;
  const [memory, network] = await Promise.allSettled([
    run('/usr/bin/vm_stat', [], { timeout: 1500, maxBuffer: 1024 * 64 }),
    run('/usr/sbin/netstat', ['-ibn'], { timeout: 1500, maxBuffer: 1024 * 64 }),
  ]);
  const current = { at, idle, total, network: network.status === 'fulfilled' ? interfaceCounters(network.value.stdout) : new Map<string, Traffic>() };
  lastSample = current;
  const recent = previous && at - previous.at <= 2 * TERMINAL_METRICS_INTERVAL;
  const delta = previous ? total - previous.total : 0;
  return {
    cpu: recent && delta > 0 ? Math.min(100, Math.max(0, 100 * (1 - (idle - previous.idle) / delta))) : undefined,
    memory: memory.status === 'fulfilled' ? memoryUsed(memory.value.stdout) : undefined,
    memoryTotal: totalmem(),
    network: recent ? networkRate(previous, current) : undefined,
  };
}

export function readTerminalMetrics(): Promise<TerminalMetrics> {
  const at = performance.now();
  if (!lastRead || at - lastRead.at >= TERMINAL_METRICS_INTERVAL) {
    lastRead = { at, result: sampleTerminalMetrics(at) };
  }
  return lastRead.result;
}
