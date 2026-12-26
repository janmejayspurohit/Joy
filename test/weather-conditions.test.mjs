import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { cities, citySearchUrl, forecastUrl, normalizeForecast, zoneCoordinates } from '../shell/weather.ts';
import { solarPosition } from '../web/src/weather/sun.ts';

const degrees = (radians) => radians * 180 / Math.PI;
const reading = { time: 1798237800, temperature_2m: 18.6, weather_code: 2, cloud_cover: 71, visibility: 9320, wind_speed_10m: 9.6, wind_direction_10m: 94 };

test('a dry reading keeps its measured values', () => {
  assert.deepEqual(normalizeForecast(reading), {
    summary: 'Partly cloudy', cloud: 0.71, precipitation: 'none', intensity: 0, thunder: false, fog: 0,
    windKph: 9.6, windFromDeg: 94, temperatureC: 18.6, observedAt: 1798237800000,
  });
});

test('every weather code maps to its summary, precipitation and intensity', () => {
  const expected = {
    0: ['Clear', 'none', 0], 1: ['Mostly clear', 'none', 0], 2: ['Partly cloudy', 'none', 0], 3: ['Overcast', 'none', 0],
    45: ['Fog', 'none', 0], 48: ['Freezing fog', 'none', 0],
    51: ['Light drizzle', 'rain', 0.35], 53: ['Drizzle', 'rain', 0.6], 55: ['Heavy drizzle', 'rain', 1],
    56: ['Light freezing drizzle', 'sleet', 0.35], 57: ['Freezing drizzle', 'sleet', 1],
    61: ['Light rain', 'rain', 0.35], 63: ['Rain', 'rain', 0.6], 65: ['Heavy rain', 'rain', 1],
    66: ['Light freezing rain', 'sleet', 0.35], 67: ['Freezing rain', 'sleet', 1],
    71: ['Light snow', 'snow', 0.35], 73: ['Snow', 'snow', 0.6], 75: ['Heavy snow', 'snow', 1], 77: ['Snow grains', 'snow', 0.35],
    80: ['Light showers', 'rain', 0.35], 81: ['Showers', 'rain', 0.6], 82: ['Heavy showers', 'rain', 1],
    85: ['Light snow showers', 'snow', 0.35], 86: ['Heavy snow showers', 'snow', 1],
    95: ['Thunderstorm', 'rain', 0.6], 96: ['Thunderstorm with hail', 'rain', 0.6], 99: ['Thunderstorm with heavy hail', 'rain', 1],
  };
  for (const [code, want] of Object.entries(expected)) {
    const weather = normalizeForecast({ ...reading, weather_code: Number(code) });
    assert.deepEqual([weather.summary, weather.precipitation, weather.intensity], want, `code ${code}`);
    assert.equal(weather.thunder, Number(code) >= 95, `thunder for code ${code}`);
  }
});

test('fog follows visibility, and a fog code is never below 0.45', () => {
  assert.equal(normalizeForecast({ ...reading, visibility: 2000 }).fog, 0.75);
  assert.equal(normalizeForecast({ ...reading, visibility: 24000 }).fog, 0);
  assert.equal(normalizeForecast({ ...reading, weather_code: 45, visibility: 24000 }).fog, 0.45);
  assert.equal(normalizeForecast({ ...reading, weather_code: 48, visibility: 400 }).fog, 0.95);
});

test('missing values and an unknown code still give a usable reading', () => {
  const weather = normalizeForecast({ time: 1798237800, temperature_2m: null, weather_code: 12, cloud_cover: null, visibility: null, wind_speed_10m: null, wind_direction_10m: null });
  assert.deepEqual(weather, {
    summary: 'Unknown', cloud: 0, precipitation: 'none', intensity: 0, thunder: false, fog: 0,
    windKph: 0, windFromDeg: 0, temperatureC: null, observedAt: 1798237800000,
  });
});

test('the request asks for the rounded place and exactly the values Joy uses', () => {
  const url = new URL(forecastUrl(12.97, -77.59));
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    latitude: '12.97', longitude: '-77.59', timeformat: 'unixtime',
    current: 'temperature_2m,weather_code,cloud_cover,visibility,wind_speed_10m,wind_direction_10m',
  });
});

async function service(t, locator, fetch) {
  const { outputFiles: [bundle] } = await build({
    entryPoints: [fileURLToPath(new URL('../shell/conditions.ts', import.meta.url))],
    bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false,
  });
  const module = { exports: {} };
  const load = createRequire(import.meta.url);
  runInNewContext(bundle.text, {
    module, exports: module.exports, console: { warn() {} }, Intl, Date, URLSearchParams, AbortSignal, setTimeout, clearTimeout,
    require: (name) => (name === 'electron' ? { net: { fetch } } : load(name)),
  });
  const dir = mkdtempSync(join(tmpdir(), 'joy-weather-'));
  const executable = join(dir, 'locate');
  writeFileSync(executable, `#!/bin/sh\n${locator}\n`);
  chmodSync(executable, 0o755);
  const published = [];
  let arrived;
  const weather = new Promise((resolve) => { arrived = resolve; });
  const conditions = new module.exports.ConditionsService(executable, (next) => { published.push(next); if (next.weather) arrived(next); });
  t.after(() => { conditions.stop(); rmSync(dir, { recursive: true, force: true }); });
  return { conditions, published, weather };
}

test('the service publishes the rounded place first, then its weather', async (t) => {
  const requested = [];
  const s = await service(t, `echo '{"latitude":12.97159,"longitude":77.59456}'`, async (url) => {
    requested.push(String(url));
    return Response.json({ current: reading });
  });
  s.conditions.start();
  s.conditions.start();
  const latest = await s.weather;
  assert.deepEqual(requested, [forecastUrl(12.97, 77.59)]);
  assert.deepEqual(JSON.parse(JSON.stringify(s.published[0])), { latitude: 12.97, longitude: 77.59, source: 'device' });
  assert.equal(latest.weather.summary, 'Partly cloudy');
  assert.equal(s.published.length, 2);
  assert.equal(s.conditions.current, latest);
});

test('a refused location falls back to the time zone city', async (t) => {
  const s = await service(t, 'exit 2', async () => Response.json({ current: reading }));
  s.conditions.start();
  assert.equal((await s.weather).source, 'timezone');
});

test('a chosen city is used while the location is refused, and clearing it goes back', async (t) => {
  const urls = [];
  const s = await service(t, 'exit 2', async (url) => { urls.push(new URL(url).searchParams.get('latitude')); return Response.json({ current: reading }); });
  const until = async (source) => { while (!(s.conditions.current?.source === source && s.conditions.current.weather)) await new Promise((r) => setTimeout(r, 10)); };
  s.conditions.start();
  s.conditions.setCity({ name: 'Oslo', latitude: 59.913, longitude: 10.746 });
  await until('city');
  assert.deepEqual([s.conditions.current.latitude, s.conditions.current.longitude], [59.91, 10.75]);
  assert.equal(urls.at(-1), '59.91');
  // The city arrived during the first lookup, so one more follows it.
  await new Promise((r) => setTimeout(r, 200));
  const asked = urls.length;
  s.conditions.setCity({ name: 'Oslo', latitude: 59.913, longitude: 10.746 });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(urls.length, asked);
  s.conditions.setCity(null);
  await until('timezone');
});

test('the device location wins over a chosen city', async (t) => {
  const s = await service(t, `echo '{"latitude":12.97,"longitude":77.59}'`, async () => Response.json({ current: reading }));
  s.conditions.setCity({ name: 'Oslo', latitude: 59.913, longitude: 10.746 });
  s.conditions.start();
  assert.equal((await s.weather).source, 'device');
});

test('city search keeps populated places and names them fully', () => {
  assert.equal(new URL(citySearchUrl('São Paulo')).searchParams.get('name'), 'São Paulo');
  const at = { latitude: 1, longitude: 2 };
  assert.deepEqual(cities([
    { name: 'Oslo', admin1: 'Oslo', country: 'Norway', feature_code: 'PPLC', ...at },
    { name: 'Springfield', admin1: 'Illinois', country: 'United States', feature_code: 'PPLA', ...at },
    { name: 'Oslo Airport', country: 'Norway', feature_code: 'AIRP', ...at },
  ]).map((city) => city.name), ['Oslo, Norway', 'Springfield, Illinois, United States']);
  assert.deepEqual(cities(undefined), []);
});

test('zone.tab coordinates resolve the reference city for a time zone', () => {
  const table = '# comment\nUS\t+415100-0873900\tAmerica/Chicago\tCentral (most areas)\nIN\t+2232+08822\tAsia/Kolkata\n';
  const chicago = zoneCoordinates(table, 'America/Chicago');
  assert.ok(Math.abs(chicago.latitude - 41.85) < 0.01 && Math.abs(chicago.longitude + 87.65) < 0.01);
  const kolkata = zoneCoordinates(table, 'Asia/Kolkata');
  assert.ok(Math.abs(kolkata.latitude - 22.533) < 0.01 && Math.abs(kolkata.longitude - 88.367) < 0.01);
  assert.equal(zoneCoordinates(table, 'Europe/Nowhere'), undefined);
});

test('sun position matches Chicago solstice noon, sunset and night', () => {
  const noon = solarPosition(new Date('2026-12-22T18:00:00Z'), 41.85, -87.65);
  assert.ok(Math.abs(degrees(noon.elevation) - 24.7) < 0.5);
  assert.ok(Math.abs(degrees(noon.azimuth) - 180) < 4);
  const dusk = solarPosition(new Date('2026-12-22T22:30:00Z'), 41.85, -87.65);
  assert.ok(degrees(dusk.elevation) < 0 && degrees(dusk.elevation) > -4);
  assert.ok(degrees(dusk.azimuth) > 230 && degrees(dusk.azimuth) < 245);
  assert.ok(degrees(solarPosition(new Date('2026-12-23T04:00:00Z'), 41.85, -87.65).elevation) < -50);
});
