import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjacentPane, paneLayout, placePanes, resizeSplit, splitPane, swapPanes } from '../web/src/terminals/layout.ts';

const left = { id: 'left' };
const upper = { id: 'upper' };
const lower = { id: 'lower' };
const nested = { dir: 'row', kids: [left, { dir: 'column', kids: [upper, lower] }] };

test('nested dividers span their owning split', () => {
  const { dividers } = paneLayout(nested);
  assert.deepEqual(dividers.map(({ path, dir, start, end, at }) => ({ path, dir, start, end, at })), [
    { path: [], dir: 'row', start: 0, end: 1, at: 0.5 },
    { path: [1], dir: 'column', start: 0.5, end: 1, at: 0.5 },
  ]);
});

test('resizing a nested split leaves its ancestors and siblings alone', () => {
  const resized = resizeSplit(nested, [1], 0, 0.65, 600);
  assert.deepEqual(paneLayout(resized).rects.map(({ id, w, h }) => [id, w, h]), [
    ['left', 0.5, 1], ['upper', 0.5, 0.65], ['lower', 0.5, 0.35],
  ]);
});

test('moving one divider clamps the adjoining panes and preserves the third pane', () => {
  const tree = { dir: 'row', kids: [left, upper, lower], weights: [0.25, 0.5, 0.25] };
  const resized = resizeSplit(tree, [], 0, 1, 800);
  assert.deepEqual(resized.weights.map((size) => Math.round(size * 800)), [504, 96, 200]);
  assert.strictEqual(resizeSplit(tree, [5], 0, 0.5, 800), tree);
});

test('closing or splitting a resized pane keeps the other split proportions', () => {
  const resized = resizeSplit(nested, [], 0, 0.75, 800);
  const expanded = splitPane(resized, 'left', 'new', 'row');
  assert.deepEqual(expanded.weights, [0.375, 0.375, 0.25]);
  const [pruned] = placePanes([expanded], ['left', 'upper', 'lower'], new Map());
  assert.deepEqual(pruned.weights, [0.6, 0.4]);
});

test('swapping panes across nested groups preserves the split sizes', () => {
  const resized = resizeSplit(nested, [], 0, 0.7, 800);
  const swapped = swapPanes(resized, 'left', 'lower');
  assert.deepEqual(paneLayout(swapped).rects.map(({ id }) => id), ['lower', 'upper', 'left']);
  assert.deepEqual(swapped.weights, resized.weights);
  assert.strictEqual(swapPanes(swapped, 'left', 'missing'), swapped);
});

test('the nearest pane in the requested direction can be selected for a keyboard swap', () => {
  const { rects } = paneLayout(nested);
  assert.equal(adjacentPane(rects, 'upper', 'ArrowDown'), 'lower');
  assert.equal(adjacentPane(rects, 'lower', 'ArrowLeft'), 'left');
  assert.equal(adjacentPane(rects, 'left', 'ArrowUp'), undefined);
});
