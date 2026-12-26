import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readAssistantSession, type AssistantSession, type TerminalResumeEntry } from './sessionIdentity.ts';

const MAX_CLAUDE_RECORD_BYTES = 16 * 1024;
const PROCESS_ROW = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s+(\S{3} \S{3} [ \d]\d \d{2}:\d{2}:\d{2} \d{4})\s+(.+)$/;
const CODEX_TITLE = /^codex \| ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{5})([0-9a-f]{7}|\.\.\.)$/;
const CODEX_DATABASE = /^state_([1-9]\d*)\.sqlite$/;

type Pane = { id: string; pid: number; codexTitle?: string };
type ProcessRow = { pid: number; parent: number; group: number; foreground: number; tty: string; started: string; program: string };
type ClaudeRecord = { pid?: unknown; kind?: unknown; pidDomain?: unknown; procStart?: unknown; sessionId?: unknown };

export function processSnapshot(): Promise<Map<number, ProcessRow>> {
  return new Promise(resolve => {
    execFile('/bin/ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'pgid=', '-o', 'tpgid=', '-o', 'tty=', '-o', 'lstart=', '-o', 'comm='], {
      env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, timeout: 1000, maxBuffer: 512 * 1024,
    }, function captured(error, output): void {
      const result = new Map<number, ProcessRow>();
      if (!error) output.split('\n').forEach(line => {
        const row = PROCESS_ROW.exec(line);
        if (!row) return;
        const [, pid, parent, group, foreground, tty, started, program] = row;
        result.set(Number(pid), { pid: Number(pid), parent: Number(parent), group: Number(group), foreground: Number(foreground), tty, started, program: basename(program.trim()) });
      });
      resolve(result);
    });
  });
}

function descendsFrom(candidate: ProcessRow, root: ProcessRow, processes: ReadonlyMap<number, ProcessRow>): boolean {
  let current: ProcessRow | undefined = candidate;
  const visited = new Set<number>();
  while (current && !visited.has(current.pid)) {
    if (current.pid === root.pid) return true;
    visited.add(current.pid);
    current = processes.get(current.parent);
  }
  return false;
}

function foregroundAssistant(root: ProcessRow | undefined, processes: ReadonlyMap<number, ProcessRow>): ProcessRow | undefined {
  if (!root || root.tty === '??' || root.foreground <= 0) return undefined;
  const candidates = [...processes.values()].filter(candidate => (
    (candidate.program === 'codex' || candidate.program === 'claude') && candidate.tty === root.tty
    && candidate.group === root.foreground && descendsFrom(candidate, root, processes)
  ));
  const leader = candidates.find(candidate => candidate.pid === root.foreground);
  return leader ?? (root.group !== root.foreground && candidates.length === 1 ? candidates[0] : undefined);
}

function readClaudeIdentity(metadata: string, assistant: ProcessRow): AssistantSession | undefined {
  const record = JSON.parse(metadata) as ClaudeRecord | null;
  if (!record || record.pid !== assistant.pid || record.kind !== 'interactive' || record.procStart !== assistant.started) return undefined;
  if (record.pidDomain !== undefined && record.pidDomain !== 'darwin') return undefined;
  return readAssistantSession({ provider: 'claude', id: record.sessionId });
}

async function claudeSession(assistant: ProcessRow): Promise<AssistantSession | undefined> {
  const config = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
  const path = join(config, 'sessions', `${assistant.pid}.json`);
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.uid !== process.getuid?.() || info.size > MAX_CLAUDE_RECORD_BYTES) return undefined;
      const bytes = Buffer.alloc(MAX_CLAUDE_RECORD_BYTES + 1);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
      if (bytesRead !== info.size) return undefined;
      return readClaudeIdentity(bytes.toString('utf8', 0, bytesRead), assistant);
    } finally {
      await file.close();
    }
  } catch {
    return undefined;
  }
}

async function codexSessions(panes: readonly Pane[]): Promise<TerminalResumeEntry[]> {
  const titles = panes.flatMap(pane => {
    const match = pane.codexTitle && CODEX_TITLE.exec(pane.codexTitle);
    if (!match || match[0] !== pane.codexTitle) return [];
    const [, prefix, suffix] = match;
    return [{ id: pane.id, key: suffix === '...' ? prefix : prefix + suffix }];
  });
  if (!titles.length) return [];

  const config = process.env.CODEX_HOME ?? join(homedir(), '.codex');
  try {
    const files = await readdir(config, { withFileTypes: true });
    const database = files.flatMap(file => {
      const match = file.isFile() && CODEX_DATABASE.exec(file.name);
      if (!match) return [];
      return [{ name: file.name, version: Number(match[1]) }];
    }).sort((left, right) => right.version - left.version)[0];
    if (!database) return [];

    const db = new DatabaseSync(join(config, database.name), { readOnly: true });
    try {
      const exact = db.prepare('SELECT id, archived, thread_source FROM threads WHERE id = ?');
      const prefix = db.prepare('SELECT id, archived, thread_source FROM threads WHERE id >= ? AND id < ? LIMIT 2');
      return titles.flatMap(({ id, key }) => {
        const rows = key.length === 36 ? exact.all(key) : prefix.all(key, `${key}g`);
        if (rows.length !== 1) return [];
        const row = rows[0];
        if (!row || row.archived !== 0 || (row.thread_source !== null && row.thread_source !== 'user')) return [];
        const resume = readAssistantSession({ provider: 'codex', id: row.id });
        return resume ? [{ id, resume }] : [];
      });
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function captureAssistantSessions(panes: readonly Pane[]): Promise<TerminalResumeEntry[]> {
  if (!panes.length) return [];
  const processes = await processSnapshot();
  const idle: TerminalResumeEntry[] = [];
  const claude: Promise<TerminalResumeEntry | undefined>[] = [];
  const codex: Pane[] = [];
  panes.forEach(pane => {
    const root = processes.get(pane.pid);
    if (!root) return;
    const assistant = foregroundAssistant(root, processes);
    if (!assistant) idle.push({ id: pane.id });
    if (assistant?.program === 'codex') codex.push(pane);
    if (assistant?.program === 'claude') claude.push(claudeSession(assistant).then(resume => resume && { id: pane.id, resume }));
  });
  const [claudeEntries, codexEntries] = await Promise.all([Promise.all(claude), codexSessions(codex)]);
  return [...idle, ...claudeEntries.filter(entry => entry !== undefined), ...codexEntries];
}
