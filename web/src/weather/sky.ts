import type { Weather } from './conditions.ts';

export type SkyKind = 'clear' | 'partly' | 'cloudy' | 'rain' | 'snow' | 'sleet' | 'storm' | 'fog';

export type SkyScene = {
  kind: SkyKind;
  night: boolean;
  clouds: number;
  dark: number;
  rain: number;
  snow: number;
  lightning: boolean;
  fog: number;
  wind: number;
  windy: boolean;
};

export function skyScene(weather: Weather, sunElevationDeg: number): SkyScene {
  const night = sunElevationDeg < -4;
  const wet = weather.precipitation === 'none' ? 0 : Math.max(0.25, Math.min(1, weather.intensity));
  const windy = weather.windKph >= 30;
  const wind = Math.min(1, weather.windKph / 50);
  let kind: SkyKind;
  if (weather.thunder) kind = 'storm';
  else if (weather.precipitation !== 'none') kind = weather.precipitation;
  else if (weather.fog >= 0.5) kind = 'fog';
  else if (weather.cloud >= 0.85) kind = 'cloudy';
  else if (weather.cloud >= 0.3) kind = 'partly';
  else kind = 'clear';
  const clouds = { clear: 3, partly: 6, cloudy: 10, rain: 11, snow: 9, sleet: 10, storm: 12, fog: 4 }[kind];
  const dark = { clear: 0, partly: 0.1, cloudy: 0.35, rain: 0.55, snow: 0.25, sleet: 0.45, storm: 0.85, fog: 0.2 }[kind];
  return {
    kind,
    night,
    clouds,
    dark,
    rain: kind === 'rain' || kind === 'sleet' || kind === 'storm' ? Math.max(wet, kind === 'storm' ? 0.8 : 0) : 0,
    snow: kind === 'snow' || kind === 'sleet' ? wet : 0,
    lightning: kind === 'storm',
    fog: kind === 'fog' ? Math.max(0.5, weather.fog) : weather.fog * 0.5,
    wind,
    windy,
  };
}
