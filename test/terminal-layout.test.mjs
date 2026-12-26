import { test } from 'node:test';
import assert from 'node:assert/strict';

const { paneIds, paneRects, placePanes, splitPane } = await import('../web/src/terminals/layout.ts');

test('repeated splits in one direction stay evenly sized', function even() {
  const two = splitPane({ id: 'a' }, 'a', 'b', 'row');
  const three = splitPane(two, 'b', 'c', 'row');
  assert.deepEqual(paneRects(three).map((r) => Math.round(r.w * 3)), [1, 1, 1]);
});

test('splitting downward divides only the focused pane', function nested() {
  const tree = splitPane(splitPane({ id: 'a' }, 'a', 'b', 'row'), 'b', 'c', 'column');
  assert.deepEqual(paneRects(tree), [
    { id: 'a', x: 0, y: 0, w: 0.5, h: 1 },
    { id: 'b', x: 0.5, y: 0, w: 0.5, h: 0.5 },
    { id: 'c', x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
  ]);
});

test('a requested split joins its tab and any other new terminal gets its own', function place() {
  const intents = new Map([['b', { target: 'a', dir: 'row' }], ['c', { target: 'b', dir: 'column' }]]);
  const tabs = placePanes([{ id: 'a' }], ['a', 'b', 'c', 'other'], intents);
  assert.deepEqual(tabs.map(paneIds), [['a', 'b', 'c'], ['other']]);
});

test('closing panes collapses the split and drops empty tabs', function close() {
  const tree = splitPane(splitPane({ id: 'a' }, 'a', 'b', 'row'), 'b', 'c', 'column');
  assert.deepEqual(placePanes([tree, { id: 'd' }], ['a', 'c'], new Map()), [{ dir: 'row', kids: [{ id: 'a' }, { id: 'c' }] }]);
});
