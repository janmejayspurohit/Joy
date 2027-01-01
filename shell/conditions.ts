import { net } from 'electron';
import { readFile } from 'node:fs/promises';
import type { City } from '../core/settings.ts';
import type { Conditions } from '../web/src/weather/conditions.ts';
import { cities, citySearchUrl, forecastUrl, normalizeForecast, zoneCoordinates, type Forecast, type PlaceMatch } from './weather.ts';

const WEATHER_MS = 10 * 60 * 1000;
const RETRY_MS = 60 * 1000;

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

async function timezoneLocation(): Promise<{ latitude: number; longitude: number } | undefined> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const table = await readFile('/usr/share/zoneinfo/zone.tab', 'utf8').catch(function missing() { return ''; });
  return zoneCoordinates(table, zone);
}

export class ConditionsService {
  #publish: (conditions: Conditions) => void;
  #city: City | null = null;
  #current: Conditions | undefined;
  #timer: NodeJS.Timeout | undefined;
  #refreshes = 0;
  // Not set before the start and while a refresh is under way.
  #dueAt: number | undefined;
  #visible = true;

  constructor(publish: (conditions: Conditions) => void) {
    this.#publish = publish;
  }

  get current(): Conditions | undefined {
    return this.#current;
  }

  start(): void {
    if (!this.#refreshes) void this.#refresh();
  }

  // Without a city, the time zone says where the Mac is.
  setCity(city: City | null): void {
    if (city?.latitude === this.#city?.latitude && city?.longitude === this.#city?.longitude) return;
    this.#city = city;
    if (this.#refreshes) void this.#refresh();
  }

  // Nobody looks at the weather of a hidden window.
  watch(visible: boolean): void {
    this.#visible = visible;
    this.#schedule();
  }

  stop(): void {
    this.watch(false);
  }

  #schedule(): void {
    clearTimeout(this.#timer);
    if (this.#visible && this.#dueAt !== undefined) this.#timer = setTimeout(() => { void this.#refresh(); }, this.#dueAt - Date.now());
  }

  async #refresh(): Promise<void> {
    clearTimeout(this.#timer);
    this.#dueAt = undefined;
    const refresh = ++this.#refreshes;
    let delay = WEATHER_MS;
    try {
      const place = this.#city ?? await timezoneLocation();
      if (!place || refresh !== this.#refreshes) return;
      const at = { latitude: round(place.latitude), longitude: round(place.longitude) };
      // The sky needs only the place, so it does not wait for the weather.
      this.#publish(this.#current = { ...at, weather: this.#current?.weather });
      const response = await json<{ current: Forecast }>(forecastUrl(at.latitude, at.longitude));
      if (refresh === this.#refreshes) this.#publish(this.#current = { ...at, weather: normalizeForecast(response.current) });
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : '';
      console.warn('Joy weather:', error instanceof Error ? `${error.message}${cause}` : error);
      delay = RETRY_MS;
    } finally {
      if (refresh === this.#refreshes) {
        this.#dueAt = Date.now() + delay;
        this.#schedule();
      }
    }
  }
}
