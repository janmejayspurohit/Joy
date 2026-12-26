import { net } from 'electron';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import type { City } from '../core/settings.ts';
import type { Conditions } from '../web/src/weather/conditions.ts';
import { cities, citySearchUrl, forecastUrl, normalizeForecast, zoneCoordinates, type Forecast, type PlaceMatch } from './weather.ts';

const WEATHER_MS = 10 * 60 * 1000;
const LOCATION_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;

type Place = { latitude: number; longitude: number; source: Conditions['source'] };

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

async function json<T>(url: string): Promise<T> {
  const response = await net.fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return await response.json() as T;
}

export async function searchCities(name: string): Promise<City[]> {
  return cities((await json<{ results?: PlaceMatch[] }>(citySearchUrl(name))).results);
}

function deviceLocation(executable: string): Promise<Place | undefined> {
  return new Promise(function locate(resolve) {
    execFile(executable, [], { timeout: 25000 }, function done(error, stdout) {
      if (error) { resolve(undefined); return; }
      try {
        const fix = JSON.parse(stdout) as { latitude?: number; longitude?: number };
        resolve(typeof fix.latitude === 'number' && typeof fix.longitude === 'number'
          ? { latitude: fix.latitude, longitude: fix.longitude, source: 'device' } : undefined);
      } catch {
        resolve(undefined);
      }
    });
  });
}

async function timezoneLocation(): Promise<Place | undefined> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const table = await readFile('/usr/share/zoneinfo/zone.tab', 'utf8').catch(function missing() { return ''; });
  const hit = zoneCoordinates(table, zone);
  return hit ? { ...hit, source: 'timezone' } : undefined;
}

export class ConditionsService {
  #locator: string;
  #publish: (conditions: Conditions) => void;
  #place: Place | undefined;
  #placedAt = 0;
  #city: City | null = null;
  #moved = false;
  #current: Conditions | undefined;
  #timer: NodeJS.Timeout | undefined;
  #started = false;
  #stopped = false;

  constructor(locator: string, publish: (conditions: Conditions) => void) {
    this.#locator = locator;
    this.#publish = publish;
  }

  get current(): Conditions | undefined {
    return this.#current;
  }

  start(): void {
    if (this.#started || this.#stopped) return;
    this.#started = true;
    void this.#refresh();
  }

  // Looks the place up again, or as soon as the refresh under way has finished.
  relocate(): void {
    this.#moved = true;
    if (!this.#timer) return;
    clearTimeout(this.#timer);
    void this.#refresh();
  }

  // The city stands in for the device's location while macOS does not share it.
  setCity(city: City | null): void {
    if (city?.latitude === this.#city?.latitude && city?.longitude === this.#city?.longitude) return;
    this.#city = city;
    this.relocate();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
  }

  async #refresh(): Promise<void> {
    this.#timer = undefined;
    let delay = WEATHER_MS;
    try {
      await this.#locate();
      if (this.#place) await this.#observe(this.#place);
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : '';
      console.warn('Joy weather:', error instanceof Error ? `${error.message}${cause}` : error);
      delay = RETRY_MS;
    }
    if (!this.#stopped) this.#timer = setTimeout(() => { void this.#refresh(); }, this.#moved ? 0 : delay);
  }

  async #locate(): Promise<void> {
    if (!this.#moved && this.#place && Date.now() - this.#placedAt < LOCATION_MS) return;
    this.#moved = false;
    const place = await deviceLocation(this.#locator) ?? this.#chosen() ?? await timezoneLocation();
    if (!place) return;
    this.#place = { ...place, latitude: round(place.latitude), longitude: round(place.longitude) };
    this.#placedAt = Date.now();
    this.#current = { ...this.#place, weather: this.#current?.weather };
    this.#publish(this.#current);
  }

  #chosen(): Place | undefined {
    return this.#city ? { latitude: this.#city.latitude, longitude: this.#city.longitude, source: 'city' } : undefined;
  }

  async #observe(place: Place): Promise<void> {
    const response = await json<{ current: Forecast }>(forecastUrl(place.latitude, place.longitude));
    this.#current = { ...place, weather: normalizeForecast(response.current) };
    this.#publish(this.#current);
  }
}
