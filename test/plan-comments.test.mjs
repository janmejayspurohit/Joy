import assert from 'node:assert/strict';
import { test } from 'node:test';
import { removeComment, saveComment, saveComments } from '../web/src/comments/comments.ts';
import { EMPTY_REVIEW, markSent, newsForClaude, showLines } from '../web/src/plan/planComments.ts';
import { changedLines, moveAnchor, numberLines, quote, wholeLine } from '../web/src/plan/planLines.ts';

const el = (tagName, ...children) => ({ type: 'element', tagName, properties: {}, children });
const text = (value) => ({ type: 'text', value });
const words = (node) => node.value ?? node.children.map(words).join('');

const PLAN = ['Second listener', 'Record 20 sentences', 'Try three listeners', 'Pick the best one'];
const on = (id, line, comment) => ({ id, ...wholeLine(PLAN, line), text: comment });
const review = (...comments) => ({ ...EMPTY_REVIEW, lines: PLAN, comments });

test('every heading, paragraph, list item, table and code block is one numbered line', () => {
  const root = { type: 'root', children: [
    el('h1', text('Title')), text('\n'),
    el('ul',
      el('li', text('Plain '), el('strong', text('words')), text('\n'), el('ul', el('li', text('Nested')))),
      el('li', text('\n'), el('p', text('Loose')), text('\n'))),
    el('blockquote', el('p', text('Quoted'))), el('table', el('tr', el('td', text('Cell')), el('td', text('Next')))), el('pre', el('code', text('code'))),
  ] };
  numberLines()(root);
  const lines = [];
  (function read(node) {
    if (node.properties?.dataLine !== undefined) lines[node.properties.dataLine] = words(node).trim();
    node.children?.forEach(read);
  }(root));
  assert.deepEqual(lines, ['Title', 'Plain words', 'Nested', 'Loose', 'Quoted', 'Cell Next', 'code']);
});

test('the quoted words can run over lines, and long ones are cut', () => {
  assert.equal(quote(PLAN, { from: { line: 1, at: 7 }, to: { line: 2, at: 9 } }), '20 sentences Try three');
  assert.equal(quote(['a'.repeat(300)], wholeLine(['a'.repeat(300)], 0)), `${'a'.repeat(200)}…`);
});

test('in a new version a comment follows its line, its words, or whatever replaced them', () => {
  const after = ['Second listener', 'Before you start', 'Record 30 sentences', 'Try three listeners', 'Pick the best one'];
  assert.deepEqual([...changedLines(PLAN, after)], [1, 2]);
  const exact = { from: { line: 2, at: 4 }, to: { line: 2, at: 9 } };
  assert.deepEqual(moveAnchor(exact, PLAN, after), { from: { line: 3, at: 4 }, to: { line: 3, at: 9 } });

  const edited = ['Second listener', 'Please record 20 sentences', 'Try three listeners'];
  assert.deepEqual(moveAnchor({ from: { line: 1, at: 7 }, to: { line: 1, at: 19 } }, PLAN, edited), { from: { line: 1, at: 14 }, to: { line: 1, at: 26 } });
  assert.deepEqual(moveAnchor(wholeLine(PLAN, 3), PLAN, edited), wholeLine(edited, 2));
});

test('a submission holds only what Claude has not been told', () => {
  let current = { ...review(on('a', 1, 'Make it 30.'), on('b', 3, 'Who picks?')), note: ' Keep it short. ' };
  assert.deepEqual(newsForClaude(current), ['On “Record 20 sentences”: Make it 30.', 'On “Pick the best one”: Who picks?', 'Keep it short.']);

  current = markSent(current);
  assert.deepEqual(newsForClaude(current), []);
  current = saveComment(current, 'a', 'Make it 40.');
  current = removeComment(current, 'b');
  assert.deepEqual(newsForClaude(current), ['On “Record 20 sentences”, instead of “Make it 30.”: Make it 40.', 'I took back my comment “Who picks?”']);
  assert.deepEqual(newsForClaude(markSent(current)), []);
});

test('a comment still being written is submitted too, and one without words goes away', () => {
  const writing = review({ ...on('a', 1, ''), draft: 'Make it 30.' }, { ...on('b', 2, ''), draft: '  ' });
  assert.deepEqual(newsForClaude(writing), ['On “Record 20 sentences”: Make it 30.']);
  const saved = saveComments(writing);
  assert.deepEqual(saved.comments.map(({ id, text: comment, draft }) => [id, comment, draft]), [['a', 'Make it 30.', undefined]]);
  assert.deepEqual(removeComment(saved, 'a').removed, []);
});

test('the same words in a new version are not marked as changed', () => {
  const current = review(on('a', 1, 'Make it 30.'));
  assert.equal(showLines(current, [...PLAN]), current);
  const next = showLines(current, ['Second listener', 'Record 30 sentences', 'Try three listeners', 'Pick the best one']);
  assert.deepEqual([[...next.changed], next.comments[0].to], [[1], { line: 1, at: 19 }]);
});
