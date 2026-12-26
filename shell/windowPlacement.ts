import { app, screen, type BrowserWindow, type Rectangle } from 'electron';
import { AWAKE_DURATIONS, type AwakeDuration } from '../web/src/awake.ts';

type WindowMode = 'normal' | 'maximized';
type WindowPlacement = { bounds: Rectangle; mode: WindowMode };

const STORAGE_KEY = JSON.stringify('joy.windowPlacement');
const AWAKE_KEY = JSON.stringify('joy.awakeDuration');
const STORAGE_TIMEOUT_MS = 600;
const SPACE_SWITCH_MS = 1000;
const MAX_COORDINATE = 0x7fffffff;

function isWindowInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= -MAX_COORDINATE - 1 && value <= MAX_COORDINATE;
}

function isWindowBounds(value: unknown): value is Rectangle {
  if (typeof value !== 'object' || value === null) return false;
  const { x, y, width, height } = value as Partial<Rectangle>;
  if (!isWindowInteger(x) || !isWindowInteger(y) || !isWindowInteger(width) || !isWindowInteger(height)) return false;
  return width > 0 && height > 0 && x + width <= MAX_COORDINATE && y + height <= MAX_COORDINATE;
}

function readPlacement(raw: unknown): WindowPlacement | undefined {
  if (typeof raw !== 'string' || raw.length > 256) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return undefined;
    const { bounds, mode } = value as Partial<WindowPlacement>;
    return isWindowBounds(bounds) ? { bounds, mode: mode === 'maximized' ? mode : 'normal' } : undefined;
  } catch {
    return undefined;
  }
}

function clampToDisplay(window: BrowserWindow, bounds: Rectangle): Rectangle {
  const area = screen.getDisplayMatching(bounds).workArea;
  const [minWidth = 1, minHeight = 1] = window.getMinimumSize();
  const width = Math.max(minWidth, Math.min(bounds.width, area.width));
  const height = Math.max(minHeight, Math.min(bounds.height, area.height));
  const x = Math.max(area.x, Math.min(bounds.x, area.x + area.width - width));
  const y = Math.max(area.y, Math.min(bounds.y, area.y + area.height - height));
  return { x, y, width, height };
}

export async function runStorage(window: BrowserWindow, code: string): Promise<unknown> {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    const frame = window.webContents.mainFrame;
    if (frame.detached) return undefined;
    return await Promise.race([
      frame.executeJavaScript(code),
      new Promise<undefined>((resolve) => { timer = setTimeout(resolve, STORAGE_TIMEOUT_MS).unref(); }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export async function saveWindowPlacement(window: BrowserWindow): Promise<void> {
  if (window.isDestroyed()) return;
  const bounds = window.getNormalBounds();
  if (!isWindowBounds(bounds)) return;
  const mode: WindowMode = window.isMaximized() && !window.isFullScreen() ? 'maximized' : 'normal';
  const saved = JSON.stringify({ bounds, mode } satisfies WindowPlacement);
  await runStorage(window, `window.localStorage.setItem(${STORAGE_KEY}, ${JSON.stringify(saved)})`);
}

export async function restoreWindowPlacement(window: BrowserWindow): Promise<void> {
  const placement = readPlacement(await runStorage(window, `window.localStorage.getItem(${STORAGE_KEY})`));
  if (!placement || window.isDestroyed()) return;
  window.setBounds(clampToDisplay(window, placement.bounds));
  if (placement.mode === 'maximized' && window.isMaximizable()) window.maximize();
}

// Closing a full-screen window makes macOS jump to the desktop. Hiding the app first returns to the Space used before,
// and once that switch is over the window can close without another one.
export async function leaveFullScreenSpace(window: BrowserWindow): Promise<void> {
  if (window.isDestroyed() || !window.isFullScreen()) return;
  app.hide();
  await new Promise((resolve) => { setTimeout(resolve, SPACE_SWITCH_MS); });
}

export async function saveAwakeDuration(window: BrowserWindow, duration: AwakeDuration | null): Promise<void> {
  if (duration !== null && !AWAKE_DURATIONS.includes(duration)) return;
  await runStorage(window, `window.localStorage.setItem(${AWAKE_KEY}, ${JSON.stringify(String(duration))})`);
}

export async function restoreAwakeDuration(window: BrowserWindow): Promise<AwakeDuration | null> {
  const saved = await runStorage(window, `window.localStorage.getItem(${AWAKE_KEY})`);
  return AWAKE_DURATIONS.find(duration => String(duration) === saved) ?? null;
}
