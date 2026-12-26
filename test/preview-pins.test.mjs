import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markCommentsSent, removeComment } from '../web/src/comments/comments.ts';
import { newsFromPins, nextNumber, picturesForNews } from '../web/src/preview/pins.ts';

const files = [{ id: 'one', name: 'one.html' }, { id: 'two', name: 'two.pdf' }];
const pin = (id, number, more = {}) => ({ id, file: 'one', number, spot: { path: [], x: 0, y: 0 }, share: { x: 0.25, y: 0.5 }, words: 'Title', view: '', text: `Comment ${id}`, ...more });

test('comments are told page by page, and later only what changed', () => {
  const pins = { comments: [pin('c', 1, { file: 'two', words: '', view: '3' }), pin('a', 1), pin('b', 2)], removed: [] };
  assert.deepEqual(newsFromPins(pins, files), [
    'On one.html, 1 at “Title”: Comment a', '2 at “Title”: Comment b', 'On two.pdf, 1 at page 3, 25% across and 50% down: Comment c',
  ]);
  const sent = markCommentsSent(pins);
  assert.deepEqual(newsFromPins(sent, files), []);
  assert.deepEqual(newsFromPins(removeComment(sent, 'b'), files), ['I took back my comment “Comment b”']);
});

test('the fewest recent pictures show every new comment', () => {
  const [first, second, third] = ['1', '2', '3'].map((name) => new Blob([name]));
  const pins = [
    pin('a', 1, { picture: first, shows: new Map([['a', 1]]) }),
    pin('b', 2, { picture: second, shows: new Map([['a', 1], ['b', 2]]) }),
    pin('c', 3, { picture: third, shows: new Map([['c', 3]]) }),
  ];
  assert.deepEqual(picturesForNews(pins), [second, third]);
  assert.deepEqual(picturesForNews(markCommentsSent({ comments: pins, removed: [] }).comments), []);
});

test('a number that a picture still shows is not given to another pin', () => {
  const shows = new Map([['a', 1], ['b', 2]]);
  assert.equal(nextNumber([]), 1);
  assert.equal(nextNumber([pin('a', 1)]), 2);
  assert.equal(nextNumber([pin('a', 1, { shows })]), 3);
});
