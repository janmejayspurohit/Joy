import type { IpcMainEvent, WebContents } from 'electron';

export const APP_ORIGIN = 'joy://app';

export function devUiOrigin(value: string): string {
  const url = new URL(value);
  if (
    url.protocol !== 'http:' || (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') ||
    url.username || url.password || url.pathname !== '/' || url.search || url.hash
  ) throw new Error('Joy requires a loopback development origin.');
  return url.origin;
}

export function isJoyPage(value: string, origin: string): boolean {
  const url = URL.parse(value);
  // Node reports the origin of joy: addresses as "null", so the parts are compared instead.
  if (!url || `${url.protocol}//${url.host}` !== origin || url.username || url.password) return false;
  return url.pathname === '/' || url.pathname === '/index.html';
}

export function isJoySender(event: Pick<IpcMainEvent, 'sender' | 'senderFrame'>, contents: WebContents | undefined, origin: string): boolean {
  if (!contents || event.sender !== contents || contents.isDestroyed()) return false;
  const frame = event.senderFrame;
  return frame !== null && !frame.detached && frame === contents.mainFrame && frame.origin === origin && isJoyPage(frame.url, origin);
}

export function externalLink(value: string): string | undefined {
  const url = URL.parse(value);
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return undefined;
  return url.href;
}
