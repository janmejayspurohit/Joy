import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shortTime } from '../web/src/preview/shortTime.ts';

test('today shows the time, this week the day, and earlier the date', () => {
  const now = new Date(2026, 11, 29, 20, 5);
  const at = (day, hour, minute) => shortTime(new Date(2026, 11, day, hour, minute).getTime(), now);
  const words = (day, options) => new Date(2026, 11, day).toLocaleDateString([], options);
  assert.match(at(29, 0, 0), /12:00|00:00/);
  assert.match(at(29, 9, 12), /9:12/);
  assert.equal(at(28, 23, 59), words(28, { weekday: 'short' }));
  assert.equal(at(23, 0, 0), words(23, { weekday: 'short' }));
  assert.equal(at(22, 23, 59), words(22, { month: 'short', day: 'numeric' }));
});
