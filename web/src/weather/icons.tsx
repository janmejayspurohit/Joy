import type { ReactElement } from 'react';
import type { SkyKind } from './sky.ts';

export type IconKind = SkyKind | 'wind';

const CLOUD = 'M13.5 37C8.8 37 5 33.6 5 29.2c0-4.1 3.2-7.5 7.4-8C13.7 15.4 18.5 11.5 24.2 11.5c6.1 0 11.1 4.5 11.9 10.4 4.1.3 7.4 3.5 7.4 7.5 0 4.2-3.5 7.6-7.9 7.6Z';
const MOON_CLOUD = 'M13 37A8 8 0 0 1 12.2 21A7 7 0 0 1 17.6 16.3A10 10 0 0 1 36 21.3A7.9 7.9 0 0 1 35.6 37Z';
const BACK_CLOUD = 'M22 22a8 8 0 0 1 15.5-2.5A6.2 6.2 0 0 1 40 31.5H24Z';
const CRESCENT = 'M27 7a17 17 0 1 0 14.5 26.5A14 14 0 0 1 27 7Z';
const BOLT = 'M27.5 23 17.5 36h6.3L20.5 47 33 32.2h-6.8L31 23Z';
const DROP = 'M1.5-4.2C2.4-1.2 2.6.2 1.9 1.8A2.5 2.5 0 0 1-2.4.4C-2-1.2-.2-2.4 1.5-4.2Z';
const GUSTS = ['M5 18h22a5.5 5.5 0 1 0-5.5-5.5', 'M5 25h33a5.5 5.5 0 1 1-5.5 5.5', 'M5 32h17a5 5 0 1 1-5 5'];

const late = (seconds: number): { animationDelay: string } => ({ animationDelay: `${-seconds}s` });

function star(x: number, y: number, size: number): string {
  const waist = size * 0.132;
  return `M${x} ${y - size}Q${x + waist} ${y - waist} ${x + size} ${y}Q${x + waist} ${y + waist} ${x} ${y + size}Q${x - waist} ${y + waist} ${x - size} ${y}Q${x - waist} ${y - waist} ${x} ${y - size}Z`;
}

function flake(x: number, y: number): string {
  return `M${x} ${y - 3.5}v7M${x - 3} ${y - 1.75}l6 3.5M${x - 3} ${y + 1.75}l6-3.5`;
}

function Sun(): ReactElement {
  return (
    <>
      <circle cx="24" cy="24" r="19" fill="url(#wx-halo)" />
      <circle cx="24" cy="24" r="10.5" fill="url(#wx-sun)" />
      <path className="wx-rays" d="M24 4.5v5M24 38.5v5M4.5 24h5M38.5 24h5M10.2 10.2l3.5 3.5M34.3 34.3l3.5 3.5M10.2 37.8l3.5-3.5M34.3 13.7l3.5-3.5" stroke="#ffc84a" strokeWidth="2.4" strokeLinecap="round" />
    </>
  );
}

function Stars(): ReactElement {
  return <><path className="wx-twinkle" d={star(37, 12.5, 5)} fill="#f8f9ff" /><path className="wx-twinkle" d={star(43, 22.8, 3)} fill="#f8f9ff" style={late(1.3)} /></>;
}

function Moon(): ReactElement {
  return (
    <>
      <circle cx="22" cy="25" r="22" fill="url(#wx-moonlight)" />
      <path className="wx-rock" d={CRESCENT} fill="url(#wx-glass)" stroke="url(#wx-rim)" strokeWidth=".9" />
      <Stars />
    </>
  );
}

function Cloud({ lift = 0, fill = 'wx-cloud' }: { lift?: number; fill?: string }): ReactElement {
  return <g transform={`translate(0 ${-lift})`}><path className="wx-drift" d={CLOUD} fill={`url(#${fill})`} /></g>;
}

// A darker cloud moves behind the white one.
function TwoClouds({ lift = 0, dark = false }: { lift?: number; dark?: boolean }): ReactElement {
  return (
    <g transform={`translate(0 ${-lift})`}>
      <g className="wx-drift">
        <path className="wx-behind" d={BACK_CLOUD} fill="url(#wx-back)" />
        <path d={MOON_CLOUD} fill={dark ? 'url(#wx-storm)' : 'url(#wx-moon-cloud)'} />
        {dark && <path className="wx-lit" d={MOON_CLOUD} fill="#fff" />}
      </g>
    </g>
  );
}

function Drops({ d }: { d: string[] }): ReactElement {
  return <>{d.map((path, i) => <path key={path} className="wx-fall" d={path} stroke="#63b3ff" strokeWidth="2.6" strokeLinecap="round" style={late(0.3 + 0.37 * i)} />)}</>;
}

function Flakes({ d }: { d: string[] }): ReactElement {
  return <>{d.map((path, i) => <path key={path} className="wx-snow" d={path} stroke="#e3f4ff" strokeWidth="1.7" strokeLinecap="round" style={late(0.6 + 1.1 * i)} />)}</>;
}

function Splash({ x, after }: { x: number; after: number }): ReactElement {
  return (
    <>
      <g transform={`translate(${x} 38)`}><path className="wx-drop" d={DROP} fill="url(#wx-drop)" style={late(after)} /></g>
      <ellipse className="wx-splash" cx={x - 1.6} cy="46" rx="3" ry="1" stroke="#a9d0ff" strokeWidth=".8" style={late(after)} />
    </>
  );
}

function partly(night: boolean): ReactElement {
  if (!night) return <><g transform="translate(18 -4) scale(.62)"><Sun /></g><path className="wx-behind" d={BACK_CLOUD} fill="url(#wx-shadow)" /><Cloud /></>;
  return (
    <>
      <g transform="translate(18 -3) scale(.62)">
        <g className="wx-peek"><path className="wx-rock" d={CRESCENT} fill="url(#wx-moon)" /><Stars /><path className="wx-shoot" d="M30 24l9-9" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" /></g>
      </g>
      <TwoClouds lift={-3} />
    </>
  );
}

const ART: Record<IconKind, (night: boolean) => ReactElement> = {
  clear: (night) => (night ? <Moon /> : <Sun />),
  partly,
  cloudy: () => <TwoClouds lift={1} />,
  rain: () => <><Drops d={['m16 35-2.5 6', 'M25 36l-2.5 7', 'M34 35l-2.5 6']} /><Cloud lift={6} fill="wx-rain" /></>,
  snow: () => <><Flakes d={[flake(15, 38), flake(24, 42), flake(33, 38)]} /><Cloud lift={6} /></>,
  sleet: () => <><Drops d={['m18 36-2.5 6']} /><Flakes d={[flake(31, 39)]} /><Cloud lift={6} /></>,
  storm: () => <><Splash x={12} after={0.4} /><Splash x={38} after={0.83} /><TwoClouds lift={7} dark /><path className="wx-strike" d={BOLT} fill="url(#wx-bolt)" /></>,
  fog: () => <><Cloud lift={8} />{['M9 33.5h30', 'M13 39h26', 'M10 44.5h22'].map((d, i) => <path key={d} className="wx-slide" d={d} stroke="#c3ccdc" strokeWidth="2.6" strokeLinecap="round" style={late(1.7 * i)} />)}</>,
  wind: () => (
    <g stroke="url(#wx-wind)" strokeWidth="2.4" strokeLinecap="round">
      {GUSTS.map((d) => <path key={d} d={d} opacity=".32" />)}
      {GUSTS.map((d, i) => <path key={d} className="wx-gust" pathLength="100" d={d} style={late(0.9 * (i + 1))} />)}
      <path className="wx-blown" d={star(8, 42, 2.6)} fill="#fff6dc" stroke="none" style={late(0.8)} />
    </g>
  ),
};

function Shade({ id, to = '0 1', stops }: { id: string; to?: '0 1' | '1 1'; stops: [offset: number, color: string, opacity?: number][] }): ReactElement {
  const [x2, y2] = to.split(' ');
  return <linearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}>{stops.map(([offset, color, opacity]) => <stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />)}</linearGradient>;
}

export function WeatherIcon({ kind, night }: { kind: IconKind; night: boolean }): ReactElement {
  return (
    <svg viewBox="0 0 48 48" width="30.4" height="30.4" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="wx-halo"><stop offset=".45" stopColor="#ffb627" stopOpacity=".45" /><stop offset="1" stopColor="#ffb627" stopOpacity="0" /></radialGradient>
        <radialGradient id="wx-moonlight"><stop offset="0" stopColor="#8f9dff" stopOpacity=".55" /><stop offset="1" stopColor="#8f9dff" stopOpacity="0" /></radialGradient>
        <linearGradient id="wx-wind" gradientUnits="userSpaceOnUse" x1="4" y1="6" x2="44" y2="42"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#9fadec" /></linearGradient>
        <Shade id="wx-sun" stops={[[0, '#fff1b8'], [1, '#ff9f1c']]} />
        <Shade id="wx-moon" to="1 1" stops={[[0, '#f6f8ff'], [1, '#93a2e6']]} />
        <Shade id="wx-glass" to="1 1" stops={[[0, '#fff', 0.98], [0.55, '#c5cfff', 0.8], [1, '#7f90f0', 0.55]]} />
        <Shade id="wx-rim" to="1 1" stops={[[0, '#fff'], [0.5, '#fff', 0.35], [1, '#fff', 0.8]]} />
        <Shade id="wx-cloud" stops={[[0, '#fff'], [1, '#bac7dc']]} />
        <Shade id="wx-rain" stops={[[0, '#dde3ed'], [1, '#8f9db8']]} />
        <Shade id="wx-moon-cloud" to="1 1" stops={[[0, '#fff'], [0.5, '#dfe4fb'], [1, '#97a4e4']]} />
        <Shade id="wx-back" to="1 1" stops={[[0, '#aab4ec', 0.55], [1, '#6f7dc8', 0.55]]} />
        <Shade id="wx-shadow" to="1 1" stops={[[0, '#8d9ccd'], [1, '#6375b3']]} />
        <Shade id="wx-storm" to="1 1" stops={[[0, '#b9c0ea'], [1, '#4f5a9c']]} />
        <Shade id="wx-bolt" to="1 1" stops={[[0, '#fffbe6'], [0.5, '#ffdf9a'], [1, '#f3a75a']]} />
        <Shade id="wx-drop" to="1 1" stops={[[0, '#eef4ff'], [1, '#7f9dff']]} />
      </defs>
      {ART[kind](night)}
    </svg>
  );
}
