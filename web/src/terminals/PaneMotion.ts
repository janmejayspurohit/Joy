import type { Rect } from './layout.ts';
import { nightSky, type NightSky } from './nightSky.ts';

export type Box = [x: number, y: number, width: number, height: number];
type Drag = { id: string; pointerId: number; grip: [x: number, y: number]; corner: [x: number, y: number]; over?: string };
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

const inside = ([x, y, width, height]: Box): Box => [x + SPOT_GAP, y + SPOT_GAP, width - 2 * SPOT_GAP, height - 2 * SPOT_GAP];

// Moves the panes while one is dragged by its handle, and until all have landed.
// The terminals keep their size on the way, so their text wraps anew only once.
export class PaneMotion {
  rects: Rect[] = [];
  private drag: Drag | undefined;
  private boxes = new Map<string, Box>();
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
      pane.style.setProperty('--text-width', width);
      pane.style.setProperty('--text-height', height);
      this.boxes.set(pane.dataset.paneId ?? '', box);
    }
    const box = this.boxes.get(id);
    const goal = boxes.get(id);
    if (!box || !goal) return false;
    const [x, y] = this.place(area, point);
    this.drag = { id, pointerId: point.pointerId, grip: [x - box[0], y - box[1]], corner: [box[0], box[1]] };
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
    const [x, y] = this.place(area, point);
    const { grip, id } = this.drag;
    this.drag.corner = [x - grip[0], y - grip[1]];
    const [across, down] = [x / area.clientWidth, y / area.clientHeight];
    const under = this.rects.find((rect) => across >= rect.x && across < rect.x + rect.w && down >= rect.y && down < rect.y + rect.h);
    // Outside the panes the last landing spot stays.
    if (under) this.drag.over = under.id === id ? undefined : under.id;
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
    this.sky?.clear();
    const area = this.area();
    if (area) this.show(area);
  }

  private panes(area: HTMLElement): HTMLElement[] {
    return [...area.querySelectorAll<HTMLElement>('.term-pane')];
  }

  private place(area: HTMLElement, { clientX, clientY }: Point): [number, number] {
    const { left, top } = area.getBoundingClientRect();
    return [clientX - left, clientY - top];
  }

  private goals({ clientWidth, clientHeight }: HTMLElement): Map<string, Box> {
    const { id: held, over } = this.drag ?? {};
    const owner = (id: string): string => {
      if (!held || !over) return id;
      if (id === held) return over;
      return id === over ? held : id;
    };
    return new Map(this.rects.map(({ id, x, y, w, h }) => [owner(id), [x * clientWidth, y * clientHeight, w * clientWidth, h * clientHeight]]));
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
      moving = approach(box, held ? [...held.corner, box[2], box[3]] : goal, share(held ? HELD_SPEED : PANE_SPEED)) || moving;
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
    for (const pane of this.panes(area)) {
      const id = pane.dataset.paneId ?? '';
      const box = this.boxes.get(id);
      pane.toggleAttribute('data-pane-moving', Boolean(box));
      pane.toggleAttribute('data-pane-held', Boolean(box) && (this.drag?.id === id || (!this.drag && pane.hasAttribute('data-pane-held'))));
      ['--x', '--y', '--width', '--height'].forEach((name, side) => {
        if (box) pane.style.setProperty(name, `${box[side]}px`);
        else pane.style.removeProperty(name);
      });
    }
    const spot = area.querySelector<HTMLElement>('.term-landing');
    spot?.toggleAttribute('data-shown', Boolean(this.drag));
    spot?.style.setProperty('--area-width', `${area.clientWidth}px`);
    spot?.style.setProperty('--area-height', `${area.clientHeight}px`);
    ['--x', '--y', '--width', '--height'].forEach((name, side) => spot?.style.setProperty(name, `${this.spot[side]}px`));
  }
}
