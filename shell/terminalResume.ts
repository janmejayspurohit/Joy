import type { BrowserWindow, WebContentsDidStartNavigationEventParams, WebFrameMain } from 'electron';
import { requestSnapshot } from '../core/terminalSessions.ts';
import { runStorage } from './windowPlacement.ts';

const SESSION_KEY = 'joy.terminalSession';
const MAX_WORKSPACE_CHARS = 512 * 1024;
const TRACK_INTERVAL_MS = 10_000;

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
// Returns what to call when the window is hidden or seen again: hidden, it saves once more and then rests.
export function trackTerminalResume(window: BrowserWindow, intervalMs = TRACK_INTERVAL_MS): (visible: boolean) => void {
  let timer: NodeJS.Timeout | undefined;
  function capture(): void {
    void saveTerminalResume(window).then(function flush(): void {
      if (!window.isDestroyed()) window.webContents.session.flushStorageData();
    });
  }
  function track(visible: boolean): void {
    clearInterval(timer);
    if (visible) timer = setInterval(capture, intervalMs);
    else capture();
  }
  track(true);
  window.once('closed', function stop(): void { clearInterval(timer); });
  return track;
}
