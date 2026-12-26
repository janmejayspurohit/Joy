import type { City } from '../core/settings.ts';
import type { Precipitation, Weather } from '../web/src/weather/conditions.ts';

export type Forecast = {
  time: number;
  temperature_2m: number | null;
  weather_code: number | null;
  cloud_cover: number | null;
  visibility: number | null;
  wind_speed_10m: number | null;
  wind_direction_10m: number | null;
};

export function forecastUrl(latitude: number, longitude: number): string {
  const query = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    timeformat: 'unixtime',
    current: 'temperature_2m,weather_code,cloud_cover,visibility,wind_speed_10m,wind_direction_10m',
  });
  return `https://api.open-meteo.com/v1/forecast?${query}`;
}

export type PlaceMatch = { name: string; admin1?: string; country?: string; latitude: number; longitude: number; feature_code?: string };

export function citySearchUrl(name: string): string {
  return `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '10' })}`;
}

// The search also finds airports, parks and mountains. Codes starting with PPL are populated places.
export function cities(matches: PlaceMatch[] = []): City[] {
  return matches.filter((match) => match.feature_code?.startsWith('PPL')).map(({ name, admin1, country, latitude, longitude }) => ({
    name: [name, admin1 === name ? undefined : admin1, country].filter(Boolean).join(', '), latitude, longitude,
  }));
}

const CODES: Record<number, [string, Precipitation, number]> = {
  0: ['Clear', 'none', 0],
  1: ['Mostly clear', 'none', 0],
  2: ['Partly cloudy', 'none', 0],
  3: ['Overcast', 'none', 0],
  45: ['Fog', 'none', 0],
  48: ['Freezing fog', 'none', 0],
  51: ['Light drizzle', 'rain', 0.35],
  53: ['Drizzle', 'rain', 0.6],
  55: ['Heavy drizzle', 'rain', 1],
  56: ['Light freezing drizzle', 'sleet', 0.35],
  57: ['Freezing drizzle', 'sleet', 1],
  61: ['Light rain', 'rain', 0.35],
  63: ['Rain', 'rain', 0.6],
  65: ['Heavy rain', 'rain', 1],
  66: ['Light freezing rain', 'sleet', 0.35],
  67: ['Freezing rain', 'sleet', 1],
  71: ['Light snow', 'snow', 0.35],
  73: ['Snow', 'snow', 0.6],
  75: ['Heavy snow', 'snow', 1],
  77: ['Snow grains', 'snow', 0.35],
  80: ['Light showers', 'rain', 0.35],
  81: ['Showers', 'rain', 0.6],
  82: ['Heavy showers', 'rain', 1],
  85: ['Light snow showers', 'snow', 0.35],
  86: ['Heavy snow showers', 'snow', 1],
  95: ['Thunderstorm', 'rain', 0.6],
  96: ['Thunderstorm with hail', 'rain', 0.6],
  99: ['Thunderstorm with heavy hail', 'rain', 1],
};

export function normalizeForecast(current: Forecast): Weather {
  const code = current.weather_code;
  const entry = code === null ? undefined : CODES[code];
  const summary = entry ? entry[0] : 'Unknown';
  const precipitation = entry ? entry[1] : 'none';
  const intensity = entry ? entry[2] : 0;
  const cloud = current.cloud_cover === null ? 0 : current.cloud_cover / 100;
  const fogFromVisibility = current.visibility === null ? 0 : Math.max(0, 1 - current.visibility / 8000);
  const fog = (code === 45 || code === 48) ? Math.max(fogFromVisibility, 0.45) : fogFromVisibility;
  return {
    summary,
    cloud,
    precipitation,
    intensity,
    thunder: code !== null && code >= 95,
    fog,
    windKph: current.wind_speed_10m ?? 0,
    windFromDeg: current.wind_direction_10m ?? 0,
    temperatureC: current.temperature_2m,
    observedAt: current.time * 1000,
  };
}

export function zoneCoordinates(zoneTab: string, zone: string): { latitude: number; longitude: number } | undefined {
  const row = zoneTab.split('\n').find((line) => line.split('\t')[2] === zone);
  const match = row?.split('\t')[1]?.match(/^([+-])(\d{2})(\d{2})(\d{2})?([+-])(\d{3})(\d{2})(\d{2})?$/);
  if (!match) return undefined;
  const [, latSign, latD, latM, latS, lonSign, lonD, lonM, lonS] = match;
  const degrees = (sign: string, d: string, m: string, s?: string): number =>
    (sign === '-' ? -1 : 1) * (Number(d) + Number(m) / 60 + Number(s ?? 0) / 3600);
  return { latitude: degrees(latSign, latD, latM, latS), longitude: degrees(lonSign, lonD, lonM, lonS) };
}
