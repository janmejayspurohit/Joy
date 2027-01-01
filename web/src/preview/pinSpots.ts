import type { Place } from '../comments/Pins.tsx';

// A place in a page: an element, found by its position among its siblings from the root down, and how far across and down it.
export type Spot = { path: number[]; x: number; y: number };
// Where a click was: the spot to come back to, the words there, and how far across and down the whole page.
export type Mark = { spot: Spot; words: string; share: { x: number; y: number } };
type FrameMessage = { escape?: true; dragging?: true; ready?: true; places?: [string, Place | undefined][]; mark?: Mark };

// These also run inside a previewed page, as text, so each may only use what it is given.
export function readSpot(root: Element, target: Element, { left, top }: Place): Spot {
  const path: number[] = [];
  for (let at = target; at !== root && at.parentElement; at = at.parentElement) path.unshift([...at.parentElement.children].indexOf(at));
  const box = target.getBoundingClientRect();
  return { path, x: (left - box.left) / (box.width || 1), y: (top - box.top) / (box.height || 1) };
}

export function findSpot(root: Element, { path, x, y }: Spot): Place | undefined {
  let at = root;
  for (const index of path) at = at.children[index] ?? at;
  const box = at.getBoundingClientRect();
  return box.width || box.height ? { left: box.left + x * box.width, top: box.top + y * box.height } : undefined;
}

// Empty when the click was on the page itself, where the nearest words could be anywhere.
export function wordsNear(target: Element): string {
  if (target.matches('html, body, [data-pins]')) return '';
  const block = target.closest<HTMLElement>('p, li, h1, h2, h3, h4, h5, h6, td, th, pre, button, a, label, text') ?? target as HTMLElement;
  const words = (block.innerText ?? block.textContent ?? '').replace(/\s+/g, ' ').trim();
  return words.length > 60 ? `${words.slice(0, 60)}…` : words;
}

function markSpot(read: typeof readSpot, near: typeof wordsNear) {
  return (root: Element, target: Element, place: Place): Mark => {
    const { x, y } = read(root, root, place);
    return { spot: read(root, target, place), words: near(target), share: { x, y } };
  };
}

export const readMark = markSpot(readSpot, wordsNear);

// Tells Joy about Escape, about files dragged over it, about clicks the page has no use for, and where its pins are. Option-click is always a comment.
export const FRAME_SCRIPT = `{
  const readSpot = ${readSpot}, findSpot = ${findSpot}, wordsNear = ${wordsNear};
  const markSpot = (${markSpot})(readSpot, wordsNear);
  const root = document.documentElement;
  const tell = (message) => parent.postMessage({ joyPreview: message }, '*');
  let pins = [], down = { clientX: 0, clientY: 0 };
  const report = () => tell({ places: pins.map(([id, spot]) => [id, findSpot(root, spot)]) });
  let under, over, option = false;
  // Puts the pin under the pointer wherever a click would drop one: everywhere with Option, else where the page does not react by itself.
  const takesPin = (target) => {
    under = target;
    over?.removeAttribute('data-joy-pin');
    const reacts = !option && (target.closest('a, button, input, select, textarea, label, summary, video, audio, [onclick], [role="button"], [contenteditable]') || getComputedStyle(target).cursor === 'pointer');
    over = reacts ? undefined : target;
    over?.setAttribute('data-joy-pin', '');
    return !reacts;
  };
  const holdOption = (held) => {
    if (held === option) return;
    option = held;
    if (under) takesPin(under);
  };
  const comment = ({ target, clientX: left, clientY: top }) => tell({ mark: markSpot(root, target, { left, top }) });
  addEventListener('message', ({ source, data }) => {
    if (source !== parent) return;
    if (typeof data?.joyOption === 'boolean') holdOption(data.joyOption);
    if (!Array.isArray(data?.joyPins)) return;
    pins = data.joyPins;
    report();
  });
  addEventListener('DOMContentLoaded', () => tell({ ready: true }));
  addEventListener('keydown', (event) => {
    if (!event.isTrusted || event.defaultPrevented || event.key !== 'Escape' || event.isComposing || event.repeat) return;
    event.preventDefault();
    tell({ escape: true });
  });
  addEventListener('dragenter', ({ isTrusted, dataTransfer }) => { if (isTrusted && dataTransfer.types.includes('Files')) tell({ dragging: true }); });
  addEventListener('pointerdown', (event) => { down = event; }, true);
  addEventListener('click', (event) => {
    if (!event.isTrusted || !event.altKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    comment(event);
  }, true);
  addEventListener('click', (event) => {
    if (!event.isTrusted || event.defaultPrevented || !document.getSelection().isCollapsed) return;
    if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 4) return;
    if (takesPin(event.target)) comment(event);
  });
  addEventListener('pointerover', ({ target, altKey }) => { option = altKey; takesPin(target); }, true);
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'keyup']) addEventListener(type, ({ altKey }) => holdOption(altKey), true);
  for (const type of ['scroll', 'resize', 'load', 'click', 'keyup', 'transitionend', 'animationend']) addEventListener(type, () => requestAnimationFrame(report), true);
}`;

export function readFrameMessage(event: MessageEvent<unknown>, frame: HTMLIFrameElement | null): FrameMessage | undefined {
  if (event.origin !== 'null' || !frame || event.source !== frame.contentWindow) return undefined;
  const { data } = event;
  if (!data || typeof data !== 'object' || !('joyPreview' in data)) return undefined;
  return data.joyPreview && typeof data.joyPreview === 'object' ? data.joyPreview : undefined;
}
