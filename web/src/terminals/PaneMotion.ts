import type { Rect } from './layout.ts';
import { nightSky, type NightSky } from './nightSky.ts';

export type Box = [x: number, y: number, width: number, height: number];
type Place = [x: number, y: number];
type Drag = { id: string; pointerId: number; from: Place; at: Place; home: Box; over?: string };
type Point = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;

// Each second, e to the power of minus this much of the way is left: the same motion at 60 and at 120 pictures a second.
const HELD_SPEED = 28;
const PANE_SPEED = 13;
const SPOT_SPEED = 15;
const LONGEST_STEP = 0.04;
const SPOT_GAP = 6;

function approach(box: Box, goal: Box, share: number): boolean {
  let moving = false;
  goal.forEach((value, side) => {
    const rest = value - box[side];
    if (Math.abs(rest) < 0.3) { box[side] = value; return; }
    box[side] += rest * share;
    moving = true;
  });
  return moving;
}

// How far into another pane the pointer has to go before the two change places: as far as it came to reach that pane's edge.
function isDeep(from: number, to: number, start: number, size: number): boolean {
  const way = Math.max(start - from, from - start - size);
  const depth = from < start ? to - start : start + size - to;
  return way > 0 && depth >= Math.min(size / 2, Math.max(size / 5, way));
}

const inside = ([x, y, width, height]: Box): Box => [x + SPOT_GAP, y + SPOT_GAP, width - 2 * SPOT_GAP, height - 2 * SPOT_GAP];

// Moves the panes while one is dragged by its handle, and until all have landed.
// Their text takes the size of the new place at once, so it wraps anew once for each change of places.
export class PaneMotion {
  rects: Rect[] = [];
  private drag: Drag | undefined;
  private boxes = new Map<string, Box>();
  private edges = new Map<string, [width: number, height: number]>();
  private spot: Box = [0, 0, 0, 0];
  private sky: NightSky | undefined;
  private frame = 0;
  private last = 0;

  constructor(private readonly area: () => HTMLElement | null) {}

  start(point: Point, id: string): boolean {
    const area = this.area();
    if (!area || this.drag) return false;
    const boxes = this.goals(area);
    for (const pane of this.panes(area)) {
      const box = boxes.get(pane.dataset.paneId ?? '');
      const host = pane.querySelector('.term-host');
      if (!box || !host || this.boxes.has(pane.dataset.paneId ?? '')) continue;
      const { width, height } = getComputedStyle(host);
      this.edges.set(pane.dataset.paneId ?? '', [box[2] - parseFloat(width), box[3] - parseFloat(height)]);
      this.boxes.set(pane.dataset.paneId ?? '', box);
    }
    const box = this.boxes.get(id);
    const goal = boxes.get(id);
    if (!box || !goal) return false;
    const from = this.place(area, point);
    this.drag = { id, pointerId: point.pointerId, from, at: from, home: [...box] };
    this.spot = inside(goal);
    const canvas = area.querySelector<HTMLCanvasElement>('.term-landing canvas');
    if (canvas) this.sky ??= nightSky(canvas);
    this.show(area);
    this.frame ||= requestAnimationFrame(this.step);
    return true;
  }

  move(point: Point): void {
    const area = this.area();
    if (!area || this.drag?.pointerId !== point.pointerId) return;
    const { from, id } = this.drag;
    const [x, y] = this.drag.at = this.place(area, point);
    const under = [...this.homes(area)].find(([, [left, top, width, height]]) => x >= left && x < left + width && y >= top && y < top + height);
    // Outside the panes, and before the pointer is deep enough in one, the last landing spot stays.
    if (!under) return;
    const [target, [left, top, width, height]] = under;
    if (target === id) this.drag.over = undefined;
    else if (isDeep(from[0], x, left, width) || isDeep(from[1], y, top, height)) this.drag.over = target;
  }

  // Lets go. Returns the pane to change places with; the caller gives the new places through `rects`.
  stop(pointerId: number): { id: string; over?: string } | undefined {
    if (this.drag?.pointerId !== pointerId) return undefined;
    const { id, over } = this.drag;
    this.drag = undefined;
    return { id, over };
  }

  end(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.last = 0;
    this.drag = undefined;
    this.boxes.clear();
    this.edges.clear();
    this.sky?.clear();
    const area = this.area();
    if (area) this.show(area);
  }

  private panes(area: HTMLElement): HTMLElement[] {
    return [...area.querySelectorAll<HTMLElement>('.term-pane')];
  }

  private place(area: HTMLElement, { clientX, clientY }: Point): Place {
    const { left, top } = area.getBoundingClientRect();
    return [clientX - left, clientY - top];
  }

  private homes({ clientWidth, clientHeight }: HTMLElement): Map<string, Box> {
    return new Map(this.rects.map(({ id, x, y, w, h }) => [id, [x * clientWidth, y * clientHeight, w * clientWidth, h * clientHeight]]));
  }

  private goals(area: HTMLElement): Map<string, Box> {
    const goals = this.homes(area);
    const { id: held = '', over = '' } = this.drag ?? {};
    const [own, other] = [goals.get(held), goals.get(over)];
    return own && other ? goals.set(held, other).set(over, own) : goals;
  }

  // The held pane grows only halfway to the size of a bigger place, so the night sky stays in view, and shrinks fully to a smaller one. It keeps its handle under the pointer.
  private inHand({ from, at, home }: Drag, [, , width, height]: Box): Box {
    const [wide, high] = [Math.min(width, (home[2] + width) / 2), Math.min(height, (home[3] + height) / 2)];
    return [at[0] - (from[0] - home[0]) * wide / home[2], at[1] - (from[1] - home[1]), wide, high];
  }

  private step = (now: number): void => {
    this.frame = 0;
    const area = this.area();
    if (!area) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const passed = Math.min(LONGEST_STEP, (now - (this.last || now)) / 1000);
    this.last = now;
    const share = (speed: number): number => still ? 1 : 1 - Math.exp(-passed * speed);
    const goals = this.goals(area);
    let moving = false;
    for (const [id, box] of this.boxes) {
      const goal = goals.get(id);
      if (!goal) { this.boxes.delete(id); continue; }
      const held = this.drag?.id === id ? this.drag : undefined;
      moving = approach(box, held ? this.inHand(held, goal) : goal, share(held ? HELD_SPEED : PANE_SPEED)) || moving;
    }
    const landing = this.drag && this.boxes.has(this.drag.id) ? goals.get(this.drag.id) : undefined;
    if (landing) approach(this.spot, inside(landing), share(SPOT_SPEED));
    else this.drag = undefined;
    if (!landing && !moving) { this.end(); return; }
    this.sky?.draw(still ? 0 : now / 1000, this.spot);
    this.show(area);
    this.frame = requestAnimationFrame(this.step);
  };

  private show(area: HTMLElement): void {
    const goals = this.goals(area);
    for (const pane of this.panes(area)) {
      const id = pane.dataset.paneId ?? '';
      const box = this.boxes.get(id);
      pane.toggleAttribute('data-pane-moving', Boolean(box));
      pane.toggleAttribute('data-pane-held', Boolean(box) && (this.drag?.id === id || (!this.drag && pane.hasAttribute('data-pane-held'))));
      ['--x', '--y', '--width', '--height'].forEach((name, side) => {
        if (box) pane.style.setProperty(name, `${box[side]}px`);
        else pane.style.removeProperty(name);
      });
      const goal = goals.get(id);
      const edge = this.edges.get(id);
      if (!goal || !edge) continue;
      const [, , width, height] = this.drag?.id === id ? this.inHand(this.drag, goal) : goal;
      pane.style.setProperty('--text-width', `${width - edge[0]}px`);
      pane.style.setProperty('--text-height', `${height - edge[1]}px`);
    }
    const spot = area.querySelector<HTMLElement>('.term-landing');
    spot?.toggleAttribute('data-shown', Boolean(this.drag));
    spot?.style.setProperty('--area-width', `${area.clientWidth}px`);
    spot?.style.setProperty('--area-height', `${area.clientHeight}px`);
    ['--x', '--y', '--width', '--height'].forEach((name, side) => spot?.style.setProperty(name, `${this.spot[side]}px`));
  }
}
