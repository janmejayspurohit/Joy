import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skyScene } from '../web/src/weather/sky.ts';
import { nightShare, skyColors } from '../web/src/weather/skyPainting.ts';
import { solarPosition } from '../web/src/weather/sun.ts';

const clear = { summary: '', cloud: 0, precipitation: 'none', intensity: 0, thunder: false, fog: 0, windKph: 0, windFromDeg: 0, temperatureC: 10, observedAt: 0 };
const PLACES = { 'Kansas City': [39.1, -94.6], Hubballi: [15.4, 75.1], Oslo: [59.9, 10.8], Sydney: [-33.9, 151.2] };

function skyAt(time, [latitude, longitude], light) {
  const sun = solarPosition(new Date(time), latitude, longitude);
  const [elevation, azimuth] = [sun.elevation, sun.azimuth].map((angle) => angle * 180 / Math.PI);
  return { elevation, azimuth, scene: skyScene(clear, elevation), light };
}

for (const [place, position] of Object.entries(PLACES)) {
  for (const [day, light] of [['2026-12-21', false], ['2026-06-21', false], ['2026-12-21', true], ['2026-06-21', true]]) {
    test(`the ${light ? 'pale' : 'dark'} sky over ${place} changes gently through ${day}`, function gentle() {
      const start = Date.parse(day);
      let before = skyColors(skyAt(start, position, light)).flat();
      for (let minute = 1; minute <= 1440; minute += 1) {
        const now = skyColors(skyAt(start + minute * 60000, position, light)).flat();
        now.forEach((value, part) => {
          assert.ok(value >= (light ? 140 : 0) && value <= 255);
          assert.ok(Math.abs(value - before[part]) < 6, `minute ${minute}: ${before[part]} to ${value}`);
        });
        before = now;
      }
    });
  }
}

test('the horizon glows at sunset, and the night is dark and full of stars', function dayAndNight() {
  const scene = skyScene(clear, 1);
  const [red, , blue] = skyColors({ elevation: 1, azimuth: 250, scene })[2];
  assert.ok(red > 200 && blue < 80);
  assert.ok(Math.max(...skyColors({ elevation: -40, azimuth: 0, scene }).flat()) < 45);
  assert.equal(nightShare(-20), 1);
  assert.equal(nightShare(5), 0);
});

test('rain makes the sky greyer than a clear one', function overcast() {
  const spread = (color) => Math.max(...color) - Math.min(...color);
  const noon = { elevation: 40, azimuth: 180 };
  const wet = skyScene({ ...clear, cloud: 1, precipitation: 'rain', intensity: 0.5 }, 40);
  assert.ok(spread(skyColors({ ...noon, scene: wet })[2]) < spread(skyColors({ ...noon, scene: skyScene(clear, 40) })[2]));
});
