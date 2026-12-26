import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TERMINAL_FONTS, WEIGHT_NAMES, terminalTypeface } from '../web/src/fonts.ts';

const BUNDLED = { ubuntu: 'ubuntu-mono', geist: 'geist-mono', sourcecode: 'source-code-pro', firacode: 'fira-code', plex: 'ibm-plex-mono', cascadia: 'cascadia-code' };

test('a font without the chosen weight uses its nearest one', () => {
  const weights = (font, weight) => { const face = terminalTypeface(font, 13, weight); return [face.weight, face.boldWeight]; };
  assert.deepEqual(weights('geist', 600), [600, 700]);
  assert.deepEqual(weights('geist', 700), [700, 900]);
  assert.deepEqual(weights('ptmono', 600), [700, 700]);
  assert.deepEqual(weights('ptmono', 300), [400, 700]);
  assert.deepEqual(weights('a removed font', undefined), [400, 700]);
});

test('every weight on offer has a name, and bundled fonts load it', () => {
  const styles = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8');
  for (const [font, { weights }] of Object.entries(TERMINAL_FONTS)) {
    for (const weight of weights) {
      assert.ok(WEIGHT_NAMES[weight], `${font} ${weight}`);
      if (BUNDLED[font]) assert.ok(styles.includes(`@fontsource/${BUNDLED[font]}/${weight}.css`), `${font} ${weight}`);
    }
  }
});
