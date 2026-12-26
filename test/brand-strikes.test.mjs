import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StrikeClock } from '../web/src/brand/strikes.ts';

test('each lightning cadence fires and re-arms independently within its window', function cadences() {
  const clock = new StrikeClock(0, () => 0.5);
  assert.deepEqual(clock.update(12_499), []);
  assert.deepEqual(clock.update(12_500).map((strike) => strike.size), ['spark']);
  assert.deepEqual(clock.update(22_499), []);
  assert.deepEqual(clock.update(22_500).map((strike) => strike.size), ['surge']);
  assert.deepEqual(clock.update(25_000).map((strike) => strike.size), ['spark']);
  assert.deepEqual(clock.update(45_000).map((strike) => strike.size), ['spark', 'surge']);
});
