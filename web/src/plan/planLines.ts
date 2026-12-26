import type { Element, ElementContent, Root } from 'hast';

type Place = { line: number; at: number };
// The commented words, from one place in the plan to another.
export type Anchor = { from: Place; to: Place };

const MAX_QUOTE = 200;
const LINES = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'table']);
const BLOCKS = new Set([...LINES, 'ul', 'ol', 'blockquote', 'hr', 'section']);

function isBlock(node: ElementContent): boolean {
  return node.type === 'element' && BLOCKS.has(node.tagName);
}

// Gives the words of a list item a paragraph of their own, apart from the lists nested under them.
function wrapWords(item: Element): void {
  const children: ElementContent[] = [];
  let words: Element | undefined;
  item.children.forEach((child) => {
    if (isBlock(child)) {
      words = undefined;
      children.push(child);
      return;
    }
    if (!words && child.type === 'text' && !child.value.trim()) return;
    if (!words) {
      words = { type: 'element', tagName: 'p', properties: {}, children: [] };
      children.push(words);
    }
    words.children.push(child);
  });
  item.children = children;
}

// Keeps the words of neighbouring cells apart when a table is quoted.
function spaceCells(table: Element): void {
  table.children.forEach((child) => {
    if (child.type !== 'element') return;
    if (child.tagName === 'th' || child.tagName === 'td') child.children.push({ type: 'text', value: ' ' });
    else spaceCells(child);
  });
}

// Numbers every line that can be commented on.
export function numberLines(): (root: Root) => void {
  return function number(root): void {
    let line = 0;
    function visit(parent: Root | Element): void {
      parent.children.forEach((child) => {
        if (child.type !== 'element') return;
        if (child.tagName === 'li') wrapWords(child);
        if (child.tagName === 'table') spaceCells(child);
        if (LINES.has(child.tagName)) {
          child.properties.dataLine = line;
          line += 1;
        } else visit(child);
      });
    }
    visit(root);
  };
}

export function wholeLine(lines: readonly string[], line: number): Anchor {
  return { from: { line, at: 0 }, to: { line, at: lines[line].length } };
}

function words(lines: readonly string[], { from, to }: Anchor): string {
  return lines.slice(from.line, to.line + 1).map((text, index) => {
    const line = from.line + index;
    return text.slice(line === from.line ? from.at : 0, line === to.line ? to.at : undefined);
  }).join(' ').replace(/\s+/g, ' ').trim();
}

export function quote(lines: readonly string[], anchor: Anchor): string {
  const quoted = words(lines, anchor);
  return quoted.length > MAX_QUOTE ? `${quoted.slice(0, MAX_QUOTE)}…` : quoted;
}

// Where a line went in a new version: itself, or as far below the last line that stayed the same.
function newLine(line: number, before: readonly string[], after: readonly string[]): number {
  for (let above = line; above >= 0; above -= 1) {
    const found = after.indexOf(before[above]);
    if (found >= 0) return Math.min(after.length - 1, found + line - above);
  }
  return Math.min(after.length - 1, line);
}

// Keeps a comment on its words in a new version, or on the line that replaced them.
export function moveAnchor(anchor: Anchor, before: readonly string[], after: readonly string[]): Anchor {
  const from = newLine(anchor.from.line, before, after);
  const to = Math.max(from, newLine(anchor.to.line, before, after));
  if (after[from] === before[anchor.from.line] && after[to] === before[anchor.to.line]) {
    return { from: { line: from, at: anchor.from.at }, to: { line: to, at: anchor.to.at } };
  }
  const kept = words(before, anchor);
  const at = kept ? after[from].indexOf(kept) : -1;
  if (at >= 0) return { from: { line: from, at }, to: { line: from, at: at + kept.length } };
  return { from: { line: from, at: 0 }, to: { line: to, at: after[to].length } };
}

export function changedLines(before: readonly string[], after: readonly string[]): Set<number> {
  const known = new Set(before);
  return new Set(after.flatMap((text, line) => known.has(text) ? [] : [line]));
}
