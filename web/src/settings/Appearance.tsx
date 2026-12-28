import type { ReactElement } from 'react';
import { APP_ICONS } from '../appIcons.ts';
import type { Settings } from '../client.ts';
import { ACCENTS, THEMES } from '../themes.ts';
import { Card, Choice, Row } from './rows.tsx';

const MODES: { value: Settings['mode']; label: string }[] = [{ value: 'system', label: 'Match macOS' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }];

export function Appearance({ settings, dark, set }: { settings: Settings; dark: boolean; set: (patch: Partial<Settings>) => void }): ReactElement {
  const shade = dark ? 'dark' : 'light';
  return <>
    <Card>
      <Row title="Mode"><Choice name="Mode" kind="segments" options={MODES} chosen={settings.mode} choose={(mode) => set({ mode })} /></Row>
      <Row title="Theme"><Choice name="Theme" kind="themes" chosen={settings.theme} choose={(theme) => set({ theme })}
        options={Object.entries(THEMES).map(([value, theme]) => ({ value, label: theme.label, look: <i style={{ background: theme[shade].surface, color: theme[shade].ink }} aria-hidden="true" /> }))} /></Row>
      <Row title="Accent"><Choice name="Accent" kind="accents" chosen={settings.accent} choose={(accent) => set({ accent })}
        options={Object.entries(ACCENTS).map(([value, accent]) => ({ value, label: accent.label, look: <i style={{ color: accent[shade] }} aria-hidden="true" /> }))} /></Row>
    </Card>
    <Card title="App">
      <Row title="App icon" note="Also chooses the update animation"><Choice name="App icon" kind="icons" chosen={settings.icon} choose={(icon) => set({ icon })}
        options={(Object.keys(APP_ICONS) as Settings['icon'][]).map((value) => ({ value, label: APP_ICONS[value].label, look: <img src={APP_ICONS[value].image} alt="" width="54" height="54" /> }))} /></Row>
      <Row title="Open Joy in"><Choice name="Open Joy in" kind="segments" options={[{ value: true, label: 'Full screen' }, { value: false, label: 'A window' }]} chosen={settings.openFullScreen} choose={(openFullScreen) => set({ openFullScreen })} /></Row>
    </Card>
    <p className="setting-note">Weather by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, CC BY 4.0</p>
  </>;
}
