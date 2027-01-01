import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import { promisify } from 'node:util';
import { PTYD_SOCK } from '../core/paths.ts';

export type QuitActivity = 'active' | 'idle' | 'unknown';

type ProcessInfo = { pid: number; parent: number; tty: string; state: string; name: string };

const run = promisify(execFile);
const processOptions = { timeout: 500, killSignal: 'SIGKILL' as const, env: { LC_ALL: 'C' }, maxBuffer: 2 * 1024 * 1024 };

export function readProcesses(output: string): ProcessInfo[] | undefined {
  const processes: ProcessInfo[] = [];
  for (const line of output.trim().split('\n')) {
    const fields = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+)$/.exec(line);
    if (!fields) return undefined;
    processes.push({ pid: Number(fields[1]), parent: Number(fields[2]), tty: fields[3], state: fields[4], name: fields[5].trim() });
  }
  return processes;
}

function hasTerminal(processInfo: ProcessInfo): boolean {
  return processInfo.tty !== '??' && processInfo.tty !== '?';
}

function liveProcess(processInfo: ProcessInfo): boolean {
  return !processInfo.state.startsWith('Z');
}

export function terminalJobs(processes: ProcessInfo[], daemonPid: number, loginShell: string): QuitActivity {
  if (!processes.some(processInfo => processInfo.pid === daemonPid && liveProcess(processInfo))) return 'unknown';
  const children = processes.filter(processInfo => processInfo.parent === daemonPid && liveProcess(processInfo));
  const roots = children.filter(hasTerminal);
  const rootIds = new Set(roots.map(root => root.pid));
  const terminals = new Set(roots.map(root => root.tty));
  if (roots.some(root => root.name !== loginShell || root.state.startsWith('T'))) return 'active';
  const jobs = processes.some(processInfo => liveProcess(processInfo) && !rootIds.has(processInfo.pid) &&
    (rootIds.has(processInfo.parent) || terminals.has(processInfo.tty)));
  if (jobs) return 'active';
  // The daemon also starts a transient lsof process to track directory changes.
  if (children.some(child => !hasTerminal(child) && child.name !== 'lsof')) return 'unknown';
  return 'idle';
}

export async function terminalDaemon(): Promise<number | undefined> {
  const listener = await run('/usr/sbin/lsof', ['-nP', '-a', '-U', '-Fp', '--', PTYD_SOCK], processOptions).catch(() => undefined);
  const pids = new Set([...(listener?.stdout ?? '').matchAll(/^p([1-9]\d*)$/gm)].map(match => Number(match[1])));
  return pids.size === 1 ? [...pids][0] : undefined;
}

export async function quitActivity(): Promise<QuitActivity> {
  try {
    const daemonPid = await terminalDaemon();
    if (daemonPid === undefined) return 'unknown';
    const snapshot = await run('/bin/ps', ['-axo', 'pid=,ppid=,tty=,stat=,ucomm='], processOptions);
    const processes = readProcesses(snapshot.stdout);
    return processes ? terminalJobs(processes, daemonPid, basename(process.env.SHELL ?? '/bin/zsh')) : 'unknown';
  } catch {
    return 'unknown';
  }
}
