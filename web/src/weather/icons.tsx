import type { ReactElement } from 'react';
import type { SkyKind } from './sky.ts';

export type IconKind = SkyKind | 'wind';

const CLOUD = 'M13.5 37C8.8 37 5 33.6 5 29.2c0-4.1 3.200-7.500 7.400-8C13.700 15.400 18.500 11.500 24.200 11.500c6.100 0 11.100 4.500 11.900 10.400 4.100.3 7.400 3.500 7.400 7.500 0 4.200-3.500 7.600-7.900 7.600Z';
const BOLT = 'M26.500 24 17 36.500h6.500L20 47l13-15h-7l5-8Z';

function Sun(): ReactElement {
  return (
    <>
      <circle cx="24" cy="24" r="19" fill="url(#wx-halo)" />
      <circle cx="24" cy="24" r="10.500" fill="url(#wx-sun)" />
      <path className="wx-rays" d="M24 4.500v5M24 38.500v5M4.500 24h5M38.500 24h5M10.200 10.200l3.500 3.500M34.300 34.300l3.500 3.500M10.200 37.800l3.500-3.500M34.300 13.700l3.500-3.500" style={{ stroke: 'var(--wx-ray)' }} strokeWidth="2.400" strokeLinecap="round" />
    </>
  );
}

function Moon(): ReactElement {
  return (
    <>
      <path className="wx-rock" d="M27 7a17 17 0 1 0 14.500 26.500A14 14 0 0 1 27 7Z" fill="url(#wx-moon)" />
      <path className="wx-twinkle" d="m37 8 1.300 3.200L41.500 12.500l-3.200 1.300L37 17l-1.300-3.200-3.200-1.300 3.200-1.300Z" style={{ fill: 'var(--wx-star)' }} />
      <path className="wx-twinkle" d="M43 20l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z" style={{ fill: 'var(--wx-star)', animationDelay: '-1.3s' }} />
    </>
  );
}

function Cloud({ lift = 0, fill = 'wx-cloud' }: { lift?: number; fill?: string }): ReactElement {
  return <g transform={`translate(0 ${-lift})`}><path className="wx-drift" d={CLOUD} fill={`url(#${fill})`} /></g>;
}

function Drops({ d }: { d: string[] }): ReactElement {
  return <>{d.map((path, i) => <path key={path} className="wx-fall" d={path} style={{ stroke: 'var(--wx-drop)', animationDelay: `${-0.3 - 0.37 * i}s` }} strokeWidth="2.600" strokeLinecap="round" />)}</>;
}

function Flakes({ d }: { d: string[] }): ReactElement {
  return <>{d.map((path, i) => <path key={path} className="wx-snow" d={path} style={{ stroke: 'var(--wx-snow)', animationDelay: `${-0.6 - 1.1 * i}s` }} strokeWidth="1.700" strokeLinecap="round" />)}</>;
}

function flake(x: number, y: number): string {
  return `M${x} ${y - 3.5}v7M${x - 3} ${y - 1.75}l6 3.5M${x - 3} ${y + 1.75}l6-3.5`;
}

function partly(night: boolean): ReactElement {
  return (
    <>
      <g transform={night ? 'translate(19 -3) scale(.6)' : 'translate(18 -4) scale(.62)'}>{night ? <Moon /> : <Sun />}</g>
      <Cloud />
    </>
  );
}

const ART: Record<IconKind, (night: boolean) => ReactElement> = {
  clear: (night) => (night ? <Moon /> : <Sun />),
  partly,
  cloudy: () => <Cloud />,
  rain: () => <><Drops d={['m16 35-2.500 6', 'M25 36l-2.500 7', 'M34 35l-2.500 6']} /><Cloud lift={6} /></>,
  snow: () => <><Flakes d={[flake(15, 38), flake(24, 42), flake(33, 38)]} /><Cloud lift={6} /></>,
  sleet: () => <><Drops d={['m18 36-2.500 6']} /><Flakes d={[flake(31, 39)]} /><Cloud lift={6} /></>,
  storm: () => (
    <>
      <Drops d={['m13 34-2.500 6', 'M39 34l-2.500 6']} />
      <Cloud lift={7} fill="wx-storm" />
      <path className="wx-flash" d={BOLT} fill="url(#wx-bolt)" stroke="#b86e00" strokeWidth=".800" strokeLinejoin="round" />
    </>
  ),
  fog: () => <><Cloud lift={8} />{['M9 33.500h30', 'M13 39h26', 'M10 44.500h22'].map((path, i) => <path key={path} className="wx-slide" d={path} style={{ stroke: 'var(--wx-fog)', animationDelay: `${-1.7 * i}s` }} strokeWidth="2.600" strokeLinecap="round" />)}</>,
  wind: () => <>{['M5 18h22a5.500 5.500 0 1 0-5.500-5.500', 'M5 25h33a5.500 5.500 0 1 1-5.500 5.500', 'M5 32h17a5 5 0 1 1-5 5'].map((path, i) => <path key={path} className="wx-blow" pathLength="100" d={path} fill="none" style={{ stroke: 'var(--wx-wind)', animationDelay: `${-0.9 * i}s` }} strokeWidth="3" strokeLinecap="round" />)}</>,
};

export function WeatherIcon({ kind, night }: { kind: IconKind; night: boolean }): ReactElement {
  return (
    <svg viewBox="0 0 48 48" width="30.4" height="30.4" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="wx-halo"><stop offset="45%" stopColor="#ffb627" stopOpacity=".45" /><stop offset="100%" stopColor="#ffb627" stopOpacity="0" /></radialGradient>
        <linearGradient id="wx-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#fff1b8" /><stop offset="100%" stopColor="#ff9f1c" /></linearGradient>
        <linearGradient id="wx-moon" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" style={{ stopColor: 'var(--wx-moon-top)' }} /><stop offset="100%" style={{ stopColor: 'var(--wx-moon-base)' }} /></linearGradient>
        <linearGradient id="wx-cloud" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" style={{ stopColor: 'var(--wx-cloud-top)' }} /><stop offset="100%" style={{ stopColor: 'var(--wx-cloud-base)' }} /></linearGradient>
        <linearGradient id="wx-storm" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#c3cade" /><stop offset="100%" stopColor="#66708c" /></linearGradient>
        <linearGradient id="wx-bolt" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#fff27a" /><stop offset="100%" stopColor="#ffa600" /></linearGradient>
      </defs>
      {ART[kind](night)}
    </svg>
  );
}
