import type { Rectangle, WebContents } from 'electron';

const QUALITY = 85;

// A JPEG of one part of the window, as it is on screen.
export async function takePicture(page: WebContents, area: unknown): Promise<Uint8Array | undefined> {
  const { x, y, width, height } = (area ?? {}) as Partial<Rectangle>;
  const zoom = page.getZoomFactor();
  const [left, top, across, down] = [x, y, width, height].map((length) => Math.round(Number(length) * zoom));
  if (![left, top, across, down].every(Number.isFinite) || across < 1 || down < 1) return undefined;
  const picture = await page.capturePage({ x: left, y: top, width: across, height: down }, { stayHidden: true });
  return picture.toJPEG(QUALITY);
}
