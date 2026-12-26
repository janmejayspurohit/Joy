import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../web/src/terminals/panes.css', import.meta.url), 'utf8');

function rule(selector) {
  const start = css.indexOf(`\n${selector} {`);
  assert.notEqual(start, -1, `${selector} is missing`);
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start)).replace(/\/\*[^]*?\*\//g, '').replace(/\s+/g, ' ').trim();
}

// The owner approved this look on 2026-12-25. Ask before changing it, then update these values.
test('the dictation screen keeps its approved look', () => {
  const glow = [[11, ''], [10, ' 15%'], [7.5, ' 30%'], [4.7, ' 45%'], [2.4, ' 60%'], [1, ' 75%'], [0.4, ' 90%']]
    .map(([strength, at]) => `color-mix(in srgb, var(--accent) ${strength}%, transparent)${at}`).join(', ');
  assert.equal(rule('.term-pane > .term-dictation-status[data-animate]'),
    '--veil: color-mix(in srgb, var(--plane) 65%, #07162e); container-type: size; '
    + `background: radial-gradient(34% 40% at center, ${glow}, transparent), color-mix(in srgb, var(--veil) 50%, transparent); backdrop-filter: blur(5px);`);
  assert.match(rule('.term-dictation-layout'), /inline-size: min\(78rem, 100%\);/);
  assert.match(rule('.term-dictation-transcript'), /block-size: 10lh;.*font: 1rem\/1\.5 var\(--sans\);/);
  assert.deepEqual([1, 2, 3, 4, 5].map((band) => rule(`.term-dictation-transcript > :nth-child(${band})`)), [
    '--below: 0; block-size: 6lh;',
    '--below: 6; opacity: 0.85; filter: blur(0.6px);',
    '--below: 7; opacity: 0.7; filter: blur(1.1px);',
    '--below: 8; opacity: 0.55; filter: blur(1.7px);',
    '--below: 9; opacity: 0.4; filter: blur(2.4px);',
  ]);
});
