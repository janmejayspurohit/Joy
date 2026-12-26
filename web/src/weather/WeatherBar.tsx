import { useEffect, useState, type ReactElement } from 'react';
import type { Conditions } from './conditions.ts';
import { solarPosition } from './sun.ts';
import { skyScene } from './sky.ts';
import { WeatherIcon } from './icons.tsx';

const CACHE_KEY = 'joy.weather';
const STALE_MS = 3 * 60 * 60 * 1000;

function lastConditions(): Conditions | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { at: number; conditions: Conditions } | null;
    return saved && Date.now() - saved.at < STALE_MS ? saved.conditions : undefined;
  } catch {
    return undefined;
  }
}

export function useConditions(): Conditions | undefined {
  const [conditions, setConditions] = useState(lastConditions);
  useEffect(function subscribe() {
    function apply(next: Conditions): void {
      if (next.weather) localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), conditions: next }));
      // A new location fix arrives before its reading, so the last reading stays until then.
      setConditions((previous) => (next.weather ? next : { ...next, weather: previous?.weather }));
    }
    void window.joy?.conditions?.().then(function initial(value) { if (value) apply(value); });
    return window.joy?.onConditions?.(apply);
  }, []);
  return conditions;
}

function useMinute(): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(function tick() {
    const timer = window.setInterval(function check() { setMinute(Math.floor(Date.now() / 60000)); }, 15000);
    return function stop() { window.clearInterval(timer); };
  }, []);
  return minute;
}

export function WeatherBar({ conditions, expanded = false }: { conditions: Conditions | undefined; expanded?: boolean }): ReactElement | null {
  const minute = useMinute();
  const weather = conditions?.weather;
  if (!conditions || !weather) return null;
  const elevation = solarPosition(new Date(minute * 60000), conditions.latitude, conditions.longitude).elevation * 180 / Math.PI;
  const scene = skyScene(weather, elevation);
  const dry = scene.kind === 'clear' || scene.kind === 'partly' || scene.kind === 'cloudy';
  const kind = scene.windy && dry ? 'wind' : scene.kind;
  const summary = weather.summary.trim();
  const hasSummary = summary.length > 0 && summary.toLowerCase() !== 'unknown';
  return (
    <div className="weather-bar" data-expanded={expanded ? '' : undefined} data-sky={scene.kind} data-night={scene.night}>
      <span className={expanded && hasSummary ? 'weather-summary' : 'sr-only'}>{hasSummary ? summary : 'Weather conditions unavailable'}</span>
      <WeatherIcon kind={kind} night={scene.night} />
    </div>
  );
}
