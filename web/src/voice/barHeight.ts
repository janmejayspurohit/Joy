const UP_MS = 60;
const DOWN_MS = 240;

export type Glide = { from: number; to: number; at: number };

/** Up at an even speed, down slowing to a stop, like a level meter. */
export function barHeight({ from, to, at }: Glide, now: number): number {
  const left = 1 - Math.min(1, (now - at) / (to > from ? UP_MS : DOWN_MS));
  return to + (from - to) * (to > from ? left : left ** 2);
}
