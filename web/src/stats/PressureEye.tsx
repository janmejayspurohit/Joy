import type { ReactElement } from 'react';

export function PressureEye(): ReactElement {
  return (
    <svg width="38" height="36" viewBox="0 0 23 22" aria-hidden="true">
      <radialGradient id="iris"><stop offset="0.72" stopColor="#ff4a4a" /><stop offset="1" stopColor="#7d0505" /></radialGradient>
      <circle cx="11.5" cy="11" r="10.8" fill="#ff4a4a" opacity="0.25" />
      <circle cx="11.5" cy="11" r="9.6" fill="url(#iris)" stroke="#000" strokeWidth="0.7" />
      <circle cx="11.5" cy="11" r="5.5" fill="none" stroke="#000" strokeOpacity="0.5" strokeWidth="0.7" />
      <circle cx="11.5" cy="11" r="2.5" fill="#080808" />
      {[0, 120, 240].map((angle) => (
        <g key={angle} transform={`rotate(${angle} 11.5 11)`} fill="#080808">
          <circle cx="11.5" cy="5.4" r="1.8" />
          <path d="M9.8 5c.2-2 2-3.1 4.2-2.3-1.4.2-2 .9-1.7 2.4z" />
        </g>
      ))}
    </svg>
  );
}
