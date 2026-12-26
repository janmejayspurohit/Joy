export type SplitDir = 'row' | 'column';
type Split = { dir: SplitDir; kids: Pane[]; weights?: number[] };
export type Pane = { id: string } | Split;
export type Rect = { id: string; x: number; y: number; w: number; h: number };
export type Intent = { target: string; dir: SplitDir };
export type SplitDivider = {
  path: number[];
  index: number;
  dir: SplitDir;
  at: number;
  start: number;
  end: number;
  origin: number;
  span: number;
};

export function paneIds(node: Pane): string[] {
  return 'id' in node ? [node.id] : node.kids.flatMap(paneIds);
}

function splitWeights(node: Split): number[] {
  const weights = node.weights;
  if (!weights || weights.length !== node.kids.length || weights.some((weight) => !Number.isFinite(weight) || weight <= 0)) {
    return node.kids.map(() => 1 / node.kids.length);
  }
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return Number.isFinite(total) ? weights.map((weight) => weight / total) : node.kids.map(() => 1 / node.kids.length);
}

export function splitPane(node: Pane, target: string, id: string, dir: SplitDir): Pane {
  if ('id' in node) return node.id === target ? { dir, kids: [node, { id }] } : node;
  const at = node.kids.findIndex(function direct(kid) { return 'id' in kid && kid.id === target; });
  if (at >= 0 && node.dir === dir) {
    const kids = [...node.kids.slice(0, at + 1), { id }, ...node.kids.slice(at + 1)];
    if (!node.weights) return { dir, kids };
    const weights = splitWeights(node);
    const half = weights[at] / 2;
    weights.splice(at, 1, half, half);
    return { dir, kids, weights };
  }
  const kids = node.kids.map((kid) => splitPane(kid, target, id, dir));
  return kids.every((kid, i) => kid === node.kids[i]) ? node : { ...node, kids };
}

function prunePane(node: Pane, keep: Set<string>): Pane | undefined {
  if ('id' in node) return keep.has(node.id) ? node : undefined;
  const remaining = node.kids.map((kid) => prunePane(kid, keep));
  if (remaining.every((kid, i) => kid === node.kids[i])) return node;
  const kids = remaining.filter((kid): kid is Pane => kid !== undefined);
  if (kids.length < 2) return kids[0];
  if (!node.weights) return { dir: node.dir, kids };
  const weights = splitWeights(node).filter((_, i) => remaining[i] !== undefined);
  return { dir: node.dir, kids, weights: splitWeights({ dir: node.dir, kids, weights }) };
}

export function placePanes(tabs: Pane[], ids: string[], intents: Map<string, Intent>): Pane[] {
  const keep = new Set(ids);
  let next = tabs.map(function prune(tab) { return prunePane(tab, keep); }).filter(function present(tab): tab is Pane { return tab !== undefined; });
  const placed = new Set(next.flatMap(paneIds));
  ids.forEach(function place(id) {
    if (placed.has(id)) return;
    placed.add(id);
    const intent = intents.get(id);
    const home = intent ? next.findIndex(function holds(tab) { return paneIds(tab).includes(intent.target); }) : -1;
    if (!intent || home < 0) { next = [...next, { id }]; return; }
    next = next.map(function split(tab, i) { return i === home ? splitPane(tab, intent.target, id, intent.dir) : tab; });
  });
  return next.length === tabs.length && next.every((tab, i) => tab === tabs[i]) ? tabs : next;
}

export function paneRects(node: Pane, x = 0, y = 0, w = 1, h = 1): Rect[] {
  return paneLayout(node, x, y, w, h).rects;
}

export function paneLayout(node: Pane, x = 0, y = 0, w = 1, h = 1): { rects: Rect[]; dividers: SplitDivider[] } {
  const rects: Rect[] = [];
  const dividers: SplitDivider[] = [];

  function visit(pane: Pane, path: number[], left: number, top: number, width: number, height: number): void {
    if ('id' in pane) {
      rects.push({ id: pane.id, x: left, y: top, w: width, h: height });
      return;
    }
    const row = pane.dir === 'row';
    const origin = row ? left : top;
    const span = row ? width : height;
    let offset = 0;
    splitWeights(pane).forEach((weight, index) => {
      const start = origin + offset * span;
      const next = index === pane.kids.length - 1 ? 1 : offset + weight;
      if (index > 0) {
        dividers.push({ path, index: index - 1, dir: pane.dir, at: start, start: row ? top : left, end: row ? top + height : left + width, origin, span });
      }
      const size = (next - offset) * span;
      visit(pane.kids[index], [...path, index], row ? start : left, row ? top : start, row ? size : width, row ? height : size);
      offset = next;
    });
  }

  visit(node, [], x, y, w, h);
  return { rects, dividers };
}

function minimumPanePixels(pane: Pane, dir: SplitDir): number {
  if ('id' in pane) return 96;
  const children = pane.kids.map((kid) => minimumPanePixels(kid, dir));
  return pane.dir === dir ? children.reduce((total, size) => total + size, 0) : Math.max(...children);
}

export function resizeSplit(node: Pane, path: readonly number[], index: number, position: number, pixels: number): Pane {
  if ('id' in node || !Number.isFinite(position) || !Number.isFinite(pixels) || pixels <= 0) return node;
  const [step, ...rest] = path;
  if (step !== undefined) {
    const kid = node.kids[step];
    if (!kid) return node;
    const resized = resizeSplit(kid, rest, index, position, pixels);
    return resized === kid ? node : { ...node, kids: node.kids.map((item, i) => i === step ? resized : item) };
  }

  const leading = node.kids[index];
  const trailing = node.kids[index + 1];
  if (!leading || !trailing) return node;
  const weights = splitWeights(node);
  const start = weights.slice(0, index).reduce((total, weight) => total + weight, 0);
  const width = weights[index] + weights[index + 1];
  const leftMin = minimumPanePixels(leading, node.dir);
  const rightMin = minimumPanePixels(trailing, node.dir);
  const scale = Math.min(1 / pixels, width / (leftMin + rightMin));
  const next = Math.max(leftMin * scale, Math.min(width - rightMin * scale, position - start));
  if (next === weights[index]) return node;
  weights[index] = next;
  weights[index + 1] = width - next;
  return { ...node, weights };
}

export function swapPanes(node: Pane, from: string, to: string): Pane {
  const ids = paneIds(node);
  if (from === to || !ids.includes(from) || !ids.includes(to)) return node;

  function swap(pane: Pane): Pane {
    if ('id' in pane) {
      if (pane.id === from) return { id: to };
      if (pane.id === to) return { id: from };
      return pane;
    }
    return { ...pane, kids: pane.kids.map(swap) };
  }

  return swap(node);
}

export function adjacentPane(rects: Rect[], id: string, key: string): string | undefined {
  const from = rects.find((pane) => pane.id === id);
  if (!from) return undefined;
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const backward = key === 'ArrowLeft' || key === 'ArrowUp';
  const axis = horizontal ? 'x' : 'y';
  const extent = horizontal ? 'w' : 'h';
  const cross = horizontal ? 'y' : 'x';
  const crossExtent = horizontal ? 'h' : 'w';
  const candidates = rects.flatMap((pane) => {
    const distance = backward ? from[axis] - (pane[axis] + pane[extent]) : pane[axis] - (from[axis] + from[extent]);
    const overlap = Math.min(pane[cross] + pane[crossExtent], from[cross] + from[crossExtent]) - Math.max(pane[cross], from[cross]);
    if (distance < -Number.EPSILON || overlap <= Number.EPSILON) return [];
    const offset = Math.abs(pane[cross] + pane[crossExtent] / 2 - (from[cross] + from[crossExtent] / 2));
    return [{ id: pane.id, distance, offset }];
  });
  return candidates.sort((a, b) => a.distance - b.distance || a.offset - b.offset)[0]?.id;
}
