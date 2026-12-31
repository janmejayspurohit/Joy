import type { ReactElement } from 'react';
import type { Palette } from '../themes.ts';

/** A small Joy window, painted in all the colors of one theme. */
export function ThemePicture({ palette: { plane, surface, raised, sunken, grid, ink, ink2, ink3 } }: { palette: Palette }): ReactElement {
  return (
    <svg viewBox="0 0 128 80" aria-hidden="true">
      <rect width="128" height="80" fill={plane} />
      <path d="M0 0h17v80H0z" fill={surface} />
      <path d="M17.5 0v80" stroke={grid} />
      <circle cx="8.5" cy="11.5" r="2.5" fill="var(--accent)" />
      <circle cx="8.5" cy="22.5" r="2.5" fill={ink3} />
      <circle cx="8.5" cy="33.5" r="2.5" fill={ink3} />
      <rect x="22.5" y="6.5" width="33" height="8" rx="3" fill={raised} stroke={grid} />
      <rect x="59.5" y="6.5" width="25" height="8" rx="3" fill="none" stroke={grid} />
      <rect x="22.5" y="20.5" width="99" height="53" rx="5" fill={sunken} stroke={grid} />
      <g strokeWidth="3" strokeLinecap="round">
        <path d="M30 29.5h49" stroke={ink} />
        <path d="M30 38.5h71M30 47.5h57" stroke={ink2} />
        <path d="M30 56.5h35" stroke={ink3} />
      </g>
      <rect x="28" y="62" width="6" height="7" fill="var(--accent)" />
      <rect x="0.5" y="0.5" width="127" height="79" rx="9.5" fill="none" stroke={grid} />
    </svg>
  );
}
