import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skyScene } from '../web/src/weather/sky.ts';

const base = { summary: '', cloud: 0.1, precipitation: 'none', intensity: 0, thunder: false, fog: 0, windKph: 8, windFromDeg: 0, temperatureC: 10, observedAt: 0 };

test('pleasant daytime weather shows a few light clouds and no precipitation', function pleasant() {
  const scene = skyScene(base, 30);
  assert.equal(scene.kind, 'clear');
  assert.equal(scene.night, false);
  assert.ok(scene.clouds >= 3 && scene.clouds <= 4);
  assert.equal(scene.rain, 0);
  assert.equal(scene.snow, 0);
  assert.equal(scene.lightning, false);
});

test('thunder overrides rain into a dark storm with lightning and rain', function storm() {
  const scene = skyScene({ ...base, cloud: 1, precipitation: 'rain', intensity: 0.4, thunder: true }, 20);
  assert.equal(scene.kind, 'storm');
  assert.equal(scene.lightning, true);
  assert.ok(scene.rain >= 0.8);
  assert.ok(scene.dark > 0.5);
});

test('snow, sleet, fog and cloud cover map to their own scenes', function kinds() {
  assert.equal(skyScene({ ...base, precipitation: 'snow', intensity: 0.6 }, 10).kind, 'snow');
  const sleet = skyScene({ ...base, precipitation: 'sleet', intensity: 0.6 }, 10);
  assert.ok(sleet.rain > 0 && sleet.snow > 0);
  assert.equal(skyScene({ ...base, fog: 0.7 }, 10).kind, 'fog');
  assert.equal(skyScene({ ...base, cloud: 0.5 }, 10).kind, 'partly');
  assert.equal(skyScene({ ...base, cloud: 1 }, 10).kind, 'cloudy');
});

test('night and wind come from sun elevation and wind speed', function nightWind() {
  assert.equal(skyScene(base, -12).night, true);
  assert.equal(skyScene(base, -2).night, false);
  assert.equal(skyScene({ ...base, windKph: 35 }, 10).windy, true);
  assert.equal(skyScene({ ...base, windKph: 12 }, 10).windy, false);
});
