import type { PreviewFile } from './preview.ts';

// Shared by the window and Core.

// A Markdown file on its own is a plan. It opens beside the chat, where its lines can be commented on.
export function isPlan(files: readonly PreviewFile[]): boolean {
  return files.length === 1 && files[0].kind === 'markdown';
}

// Encoded for sending, this many bytes still fit in one message.
export const MAX_IMAGES = 6;
export const MAX_PIN_PICTURES = 12;
export const MAX_IMAGE_BYTES = 10 * 1024 ** 2;
