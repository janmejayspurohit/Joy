import type { BrowserWindow, WebContentsDidStartNavigationEventParams, WebFrameMain } from 'electron';
import { connect } from 'node:net';
import { PTYD_SOCK } from '../core/paths.ts';
import { readAssistantSession, type TerminalResumeEntry } from '../ptyd/sessionIdentity.ts';
import { runStorage } from './windowPlacement.ts';

const SESSION_KEY = 'joy.terminalSession';
const MAX_WORKSPACE_CHARS = 512 * 1024;
const MAX_SNAPSHOT_BYTES = 64 * 1024;
const SNAPSHOT_TIMEOUT_MS = 1500;
const TRACK_INTERVAL_MS = 10_000;

function readSnapshot(value: unknown): TerminalResumeEntry[] {
  if (!Array.isArray(value)) return [];
  const terminals = new Map<string, TerminalResumeEntry>();
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== 'object') continue;
    const { id, resume: candidate } = entry as Partial<TerminalResumeEntry>;
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || terminals.has(id)) continue;
    const resume = readAssistantSession(candidate);
    if (resume || candidate === undefined) terminals.set(id, { id, resume });
  }
  return [...terminals.values()];
}

function requestSnapshot(): Promise<TerminalResumeEntry[]> {
  return new Promise(function request(resolve) {
    const socket = connect(PTYD_SOCK);
    let buffer = '';
    let bytes = 0;
    let finished = false;
    const deadline = setTimeout(unavailable, SNAPSHOT_TIMEOUT_MS).unref();

    function finish(terminals: TerminalResumeEntry[]): void {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      socket.destroy();
      resolve(terminals);
    }

    function unavailable(): void { finish([]); }

    function receive(chunk: string): void {
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_SNAPSHOT_BYTES) { unavailable(); return; }
      buffer += chunk;
      for (let end = buffer.indexOf('\n'); end !== -1; end = buffer.indexOf('\n')) {
        try {
          const response = JSON.parse(buffer.slice(0, end)) as { ev?: unknown; terminals?: unknown } | null;
          if (response?.ev === 'resume-snapshot') { finish(readSnapshot(response.terminals)); return; }
          if (response?.ev === 'error') { unavailable(); return; }
        } catch { unavailable(); return; }
        buffer = buffer.slice(end + 1);
      }
    }

    socket.setEncoding('utf8');
    socket.on('data', receive);
    socket.once('error', unavailable);
    socket.once('close', unavailable);
    socket.once('connect', function ask(): void {
      socket.write('{"op":"resume-snapshot"}\n');
    });
  });
}

function activeStorageFrame(window: BrowserWindow): WebFrameMain | undefined {
  if (window.isDestroyed()) return undefined;
  const contents = window.webContents;
  if (contents.isDestroyed() || contents.isLoadingMainFrame()) return undefined;
  const frame = contents.mainFrame;
  return frame.detached ? undefined : frame;
}

export async function saveTerminalResume(window: BrowserWindow): Promise<void> {
  const frame = activeStorageFrame(window);
  if (!frame) return;
  const contents = window.webContents;
  const url = frame.url;
  let navigating = false;
  function navigationStarted(details: WebContentsDidStartNavigationEventParams): void {
    if (details.isMainFrame) navigating = true;
  }

  contents.on('did-start-navigation', navigationStarted);
  try {
    const terminals = await requestSnapshot().catch(() => []);
    if (navigating || activeStorageFrame(window) !== frame || frame.url !== url) return;
    await runStorage(window, `(() => {
      if (window.location.href !== ${JSON.stringify(url)}) return;
      const key = ${JSON.stringify(SESSION_KEY)};
      const saved = window.localStorage.getItem(key);
      if (!saved || saved.length > ${MAX_WORKSPACE_CHARS}) return;
      const workspace = JSON.parse(saved);
      if (!Array.isArray(workspace?.terminals)) return;
      const captured = new Map(${JSON.stringify(terminals)}.map(({ id, resume }) => [id, resume]));
      for (const entry of workspace.terminals) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !captured.has(entry.id)) continue;
        const resume = captured.get(entry.id);
        if (resume) entry.resume = resume;
        else delete entry.resume;
      }
      const merged = JSON.stringify(workspace);
      if (merged !== saved) window.localStorage.setItem(key, merged);
    })()`);
  } finally {
    contents.off('did-start-navigation', navigationStarted);
  }
}

// Chromium can hold storage writes in memory for a minute, so a crash would lose them without the flush.
export function trackTerminalResume(window: BrowserWindow, intervalMs = TRACK_INTERVAL_MS): void {
  const timer = setInterval(function capture(): void {
    void saveTerminalResume(window).then(function flush(): void {
      if (!window.isDestroyed()) window.webContents.session.flushStorageData();
    });
  }, intervalMs);
  window.once('closed', function stop(): void { clearInterval(timer); });
}
