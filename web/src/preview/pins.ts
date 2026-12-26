import { tellComment, tellRemoved, unsentComments, type Comment } from '../comments/comments.ts';
import type { Mark } from './pinSpots.ts';

export type Pin = Comment & Mark & {
  file: string;
  number: number;
  // The page of a PDF.
  view: string;
  // What was on screen when the pin was placed, with the number of each pin in sight.
  picture?: Blob;
  shows?: ReadonlyMap<string, number>;
};
export type PreviewComments = { comments: Pin[]; removed: string[] };

export const NO_PINS: PreviewComments = { comments: [], removed: [] };

// A number that is still to be seen in a picture is not used again.
export function nextNumber(pins: readonly Pin[]): number {
  return 1 + Math.max(0, ...pins.flatMap(({ number, shows }) => [number, ...shows?.values() ?? []]));
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function where({ words, view, share }: Pin): string {
  const page = view && `page ${view}, `;
  return page + (words ? `“${words}”` : `${percent(share.x)} across and ${percent(share.y)} down`);
}

export function newsFromPins({ comments, removed }: PreviewComments, files: readonly { id: string; name: string }[]): string[] {
  const news = files.flatMap(({ id, name }) => unsentComments(comments.filter(({ file }) => file === id))
    .map((pin, index) => tellComment(`${index ? '' : `On ${name}, `}${pin.number} at ${where(pin)}`, pin)));
  return [...news, ...tellRemoved(removed)];
}

// The fewest recent pictures that show every comment that is news.
export function picturesForNews(comments: readonly Pin[]): Blob[] {
  const missing = new Set(unsentComments(comments).map(({ id }) => id));
  return comments.toReversed().flatMap(({ id, picture, shows }) => {
    if (!picture || !missing.has(id)) return [];
    shows?.forEach((_number, shown) => missing.delete(shown));
    return [picture];
  }).toReversed();
}
