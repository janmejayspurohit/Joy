import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { barHeight } from '../web/src/voice/barHeight.ts';

test('a bar glides up evenly in 60 ms and comes down slowing in 240 ms', () => {
  const up = { from: 1, to: 7, at: 1000 };
  assert.deepEqual([1000, 1030, 1060, 5000].map((now) => barHeight(up, now)), [1, 4, 7, 7]);
  const down = { from: 5, to: 1, at: 1000 };
  assert.deepEqual([1000, 1120, 1240, 5000].map((now) => barHeight(down, now)), [5, 2, 1, 1]);
});

test('a normal voice shows its real loudness, and a soft one is met half way', (t) => {
  const source = /^struct VoiceRange \{[\s\S]*?^\}/m.exec(readFileSync(new URL('../ear/JoyEar.swift', import.meta.url), 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'joy-voice-range-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'main.swift'), `import Foundation
${source[0]}
func settled(_ decibels: Float) -> Float { var range = VoiceRange(); return (0..<200).map { _ in range.levels([decibels], seconds: 0.05)[0] }.last! }
print([-10, -17, -36, -29, -37, -80].map { String(format: "%.2f", settled($0)) }.joined(separator: " "))
`);
  execFileSync('swiftc', ['-o', join(dir, 'range'), join(dir, 'main.swift')]);
  assert.equal(execFileSync(join(dir, 'range'), { encoding: 'utf8' }).trim(), '1.00 1.00 0.75 0.84 0.74 0.00');
});
