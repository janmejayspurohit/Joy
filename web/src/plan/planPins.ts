import type { Place, Places } from '../comments/Pins.tsx';
import { textPlace } from '../textPlaces.ts';
import type { PlanComment } from './planComments.ts';
import type { Anchor } from './planLines.ts';

const PIN_WIDTH = 34;

function planLine(root: ParentNode, line: number): HTMLElement | null {
  return root.querySelector(`[data-line="${line}"]`);
}

export function anchorRange(root: ParentNode, { from, to }: Anchor): Range[] {
  const [first, last] = [planLine(root, from.line), planLine(root, to.line)];
  if (!first || !last) return [];
  const range = document.createRange();
  range.setStart(...textPlace(first, from.at));
  range.setEnd(...textPlace(last, to.at));
  return [range];
}

// The line at a place, or the nearest one above or below it, and how far across and down that line the place is.
export function clickedLine(root: ParentNode, { left, top }: Place): { line: number; spot: { x: number; y: number } } | undefined {
  const [nearest] = [...root.querySelectorAll<HTMLElement>('[data-line]')].map((element) => {
    const box = element.getBoundingClientRect();
    return { element, box, away: Math.max(box.top - top, top - box.bottom, 0) };
  }).sort((first, second) => first.away - second.away);
  if (!nearest) return undefined;
  const { element, box } = nearest;
  return { line: Number(element.dataset.line), spot: { x: (left - box.left) / box.width, y: Math.max(0, Math.min(1, (top - box.top) / box.height)) } };
}

// The point a comment is about: where the click was, or the end of the marked words.
function pointOf(root: ParentNode, comment: PlanComment): Place | undefined {
  if (!comment.spot) {
    const words = anchorRange(root, comment)[0]?.getClientRects();
    const end = words?.[words.length - 1];
    return end && { left: end.right, top: end.bottom };
  }
  const box = planLine(root, comment.to.line)?.getBoundingClientRect();
  return box && { left: box.left + comment.spot.x * box.width, top: box.top + comment.spot.y * box.height };
}

// The end of the words that are on the same row as a point.
function endOfRow(line: HTMLElement, { top }: Place): Place | undefined {
  const words = document.createRange();
  words.selectNodeContents(line);
  const boxes = [...words.getClientRects()];
  const row = boxes.find(({ bottom }) => bottom >= top) ?? boxes.at(-1);
  return row && { left: Math.max(...boxes.filter((box) => box.top < row.bottom && box.bottom > row.top).map(({ right }) => right)), top: row.bottom };
}

// The open pin is at its point. The others wait at the end of their row, where they hide no words.
export function placePins(page: HTMLElement, comments: readonly PlanComment[], open: string | undefined): Places {
  const box = page.getBoundingClientRect();
  const places = new Map<string, Place>();
  const rows = new Map<string, { end: Place; ids: string[] }>();
  function put(id: string, { left, top }: Place): void {
    places.set(id, { left: Math.round(left - box.left), top: Math.round(top - box.top + page.scrollTop) });
  }
  comments.forEach((comment) => {
    const point = pointOf(page, comment);
    const line = planLine(page, comment.to.line);
    if (!point || !line) return;
    const end = comment.id === open ? undefined : endOfRow(line, point);
    if (!end) return put(comment.id, point);
    const key = `${comment.to.line} ${Math.round(end.top)}`;
    const row = rows.get(key) ?? { end, ids: [] };
    row.ids.push(comment.id);
    rows.set(key, row);
  });
  rows.forEach(({ end, ids }) => {
    const start = Math.min(end.left + 8, box.left + page.clientWidth - PIN_WIDTH * ids.length);
    ids.forEach((id, index) => put(id, { left: start + PIN_WIDTH * index, top: end.top }));
  });
  return places;
}
