import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANSI_LABELS, TERMINAL_SCHEMES, chosenScheme, terminalColors, xtermTheme } from '../web/src/terminalColors.ts';

const joy = { dark: true, palette: { sunken: '#000000', ink: '#eef1f5', ink3: '#7a818d' }, accent: '#ffffff', tint: '#ff4a00' };
const luminance = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05); };

test('every scheme is complete, and its text is readable on its background', () => {
  assert.equal(ANSI_LABELS.length, 16);
  for (const { label, colors } of [...Object.values(TERMINAL_SCHEMES), { label: 'Match Joy', colors: terminalColors(joy) }]) {
    const { ansi, ...base } = colors;
    assert.equal(ansi.length, 16, label);
    for (const color of [...ansi, ...Object.values(base)]) assert.match(color, /^#[0-9a-f]{6}$/, label);
    assert.ok(contrast(colors.foreground, colors.background) >= 4, `${label} text`);
    assert.ok(contrast(ansi[8], colors.background) >= 1.6, `${label} dim text`);
  }
});

test('the chosen scheme wins, and anything unknown follows the Joy theme', () => {
  const custom = { ...TERMINAL_SCHEMES.nord.colors, background: '#123456' };
  assert.equal(terminalColors(joy, 'dracula', custom), TERMINAL_SCHEMES.dracula.colors);
  assert.equal(terminalColors(joy, 'custom', custom), custom);
  for (const name of ['joy', 'custom', 'removed-scheme', undefined]) assert.equal(terminalColors(joy, name).foreground, joy.palette.ink);
  assert.equal(terminalColors(joy).selection, '#2b0d00');
  assert.deepEqual(['joy', 'removed-scheme', 'custom', 'nord'].map((name) => Boolean(chosenScheme(name))), [false, false, false, true]);
});

test('xterm receives each of the 16 colors under its own name', () => {
  const theme = xtermTheme(TERMINAL_SCHEMES.iterm.colors);
  assert.deepEqual([theme.background, theme.red, theme.blue, theme.brightBlack, theme.brightGreen, theme.brightWhite], ['#000000', '#bb0000', '#0000bb', '#555555', '#55ff55', '#ffffff']);
});
