export type Mode = 'system' | 'dark' | 'light';

export type Palette = { plane: string; surface: string; raised: string; sunken: string; ink: string; ink2: string; ink3: string; grid: string };

export const THEMES: Record<string, { label: string; dark: Palette; light: Palette }> = {
  graphite: {
    label: 'Graphite',
    dark: { plane: '#060708', surface: '#0c0d0f', raised: '#131518', sunken: '#08090a', ink: '#eef1f5', ink2: '#9ba3b1', ink3: '#7a818d', grid: '#1f2227' },
    light: { plane: '#f5f6f8', surface: '#ffffff', raised: '#eef0f3', sunken: '#e9ecf0', ink: '#14171c', ink2: '#5b6370', ink3: '#878e9a', grid: '#dfe3e8' },
  },
  midnight: {
    label: 'Midnight',
    dark: { plane: '#030616', surface: '#060b1f', raised: '#0c1531', sunken: '#040818', ink: '#e8eeff', ink2: '#9fadd4', ink3: '#7380a8', grid: '#17234a' },
    light: { plane: '#f2f5fc', surface: '#ffffff', raised: '#eaf0fb', sunken: '#e3e9f7', ink: '#111a33', ink2: '#4d5b80', ink3: '#7f8bab', grid: '#d6def0' },
  },
  aurora: {
    label: 'Aurora',
    dark: { plane: '#080d10', surface: '#0f171b', raised: '#162229', sunken: '#0b1215', ink: '#e6f4f2', ink2: '#93b3ae', ink3: '#62807b', grid: '#1e3036' },
    light: { plane: '#f2f8f7', surface: '#ffffff', raised: '#e8f2f0', sunken: '#e0ecea', ink: '#0f2421', ink2: '#47645f', ink3: '#7c9590', grid: '#d2e3e0' },
  },
  ember: {
    label: 'Ember',
    dark: { plane: '#0d0a09', surface: '#171210', raised: '#211a17', sunken: '#110d0b', ink: '#f4ece7', ink2: '#b3a196', ink3: '#7d6c62', grid: '#33281f' },
    light: { plane: '#f8f5f2', surface: '#ffffff', raised: '#f2ece7', sunken: '#ece4dd', ink: '#231a15', ink2: '#6b5b50', ink3: '#968679', grid: '#e4d9cf' },
  },
  amoled: {
    label: 'AMOLED',
    dark: { plane: '#000000', surface: '#000000', raised: '#0b0b0c', sunken: '#000000', ink: '#f2f2f2', ink2: '#a3a3a3', ink3: '#7c7c7c', grid: '#1c1c1e' },
    light: { plane: '#f5f5f5', surface: '#ffffff', raised: '#eeeeee', sunken: '#ebebeb', ink: '#111111', ink2: '#555555', ink3: '#767676', grid: '#dddddd' },
  },
  contrast: {
    label: 'High contrast',
    dark: { plane: '#000000', surface: '#000000', raised: '#121212', sunken: '#000000', ink: '#ffffff', ink2: '#e6e6e6', ink3: '#c8c8c8', grid: '#ffffff' },
    light: { plane: '#ffffff', surface: '#ffffff', raised: '#f0f0f0', sunken: '#ffffff', ink: '#000000', ink2: '#1a1a1a', ink3: '#333333', grid: '#000000' },
  },
};

// Dark orange and dark yellow look brown, so their `tint` for a dim background leans toward red.
export const ACCENTS: Record<string, { label: string; dark: string; light: string; tint?: string }> = {
  electric: { label: 'Electric', dark: '#3ad7ff', light: '#0074a8' },
  ultra: { label: 'Ultra violet', dark: '#a98bff', light: '#5a35d6' },
  solar: { label: 'Solar', dark: '#ffc84a', light: '#8f6200', tint: '#ffb000' },
  plasma: { label: 'Plasma', dark: '#ff5fc8', light: '#b0007a' },
  volt: { label: 'Volt', dark: '#b6f03c', light: '#4a7a00' },
  orange: { label: 'Neon orange', dark: '#ff6a00', light: '#b84a00', tint: '#ff4a00' },
  red: { label: 'Neon red', dark: '#ff2f45', light: '#c4142b' },
};

const METRIC_COLORS = {
  dark: { memory: '#22c06a', receive: '#7d8fff', send: 'color(display-p3 1 0.42 0)' },
  light: { memory: '#0b7a43', receive: '#3346d1', send: '#e85500' },
};

export type Resolved = { dark: boolean; palette: Palette; accent: string; tint: string; memory: string; receive: string; send: string };

export function resolveTheme(mode: Mode, theme: string, accent: string): Resolved {
  const dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const t = THEMES[theme] ?? THEMES.graphite;
  const palette = dark ? t.dark : t.light;
  const a = ACCENTS[accent] ?? ACCENTS.electric;
  return { dark, palette, accent: dark ? a.dark : a.light, tint: a.tint ?? a.dark, ...(dark ? METRIC_COLORS.dark : METRIC_COLORS.light) };
}

export function applyTheme(r: Resolved): void {
  const s = document.documentElement.style;
  const p = r.palette;
  const vars: Record<string, string> = { plane: p.plane, surface: p.surface, raised: p.raised, sunken: p.sunken, ink: p.ink, 'ink-2': p.ink2, 'ink-3': p.ink3, grid: p.grid, accent: r.accent, memory: r.memory, receive: r.receive, send: r.send };
  Object.entries(vars).forEach(function set([k, v]) { s.setProperty(`--${k}`, v); });
  document.documentElement.dataset.theme = r.dark ? 'dark' : 'light';
}
