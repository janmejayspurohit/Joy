import type { ReactElement } from 'react';
import type { Pressure } from './stats.ts';

const COLORS = [['#34d17a', '#0c6b3c'], ['#ffd03a', '#9a6a00'], ['#ff4a4a', '#7d0505']];

/** One mark and green while the Mac is healthy, up to three marks and red. */
export function PressureEye({ level }: { level: Pressure['level'] }): ReactElement {
  const [color, edge] = COLORS[level];
  return (
    <svg width="38" height="36" viewBox="0 0 23 22" aria-hidden="true">
      <radialGradient id="iris"><stop offset="0.72" stopColor={color} /><stop offset="1" stopColor={edge} /></radialGradient>
      <circle cx="11.5" cy="11" r="10.8" fill={color} opacity="0.25" />
      <circle cx="11.5" cy="11" r="9.6" fill="url(#iris)" stroke="#000" strokeWidth="0.7" />
      <circle cx="11.5" cy="11" r="5.5" fill="none" stroke="#000" strokeOpacity="0.5" strokeWidth="0.7" />
      <circle cx="11.5" cy="11" r="2.5" fill="#080808" />
      {Array.from({ length: level + 1 }, (_, mark) => (
        <g key={mark} transform={`rotate(${mark * 360 / (level + 1)} 11.5 11)`} fill="#080808">
          <circle cx="11.5" cy="5.4" r="1.8" />
          <path d="M9.8 5c.2-2 2-3.1 4.2-2.3-1.4.2-2 .9-1.7 2.4z" />
        </g>
      ))}
    </svg>
  );
}
