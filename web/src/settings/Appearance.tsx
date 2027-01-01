import type { ReactElement } from 'react';
import { APP_ICONS } from '../appIcons.ts';
import type { Settings } from '../client.ts';
import { ACCENTS, THEMES } from '../themes.ts';
import { CityPicker } from './CityPicker.tsx';
import { OpenAtLogin } from './OpenAtLogin.tsx';
import { Card, Choice, Row } from './rows.tsx';
import { ThemePicture } from './ThemePicture.tsx';

const MODES: { value: Settings['mode']; label: string }[] = [{ value: 'system', label: 'Match macOS' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }];

const CLIPBOARD_SIZES = [20, 50, 100, 250].map((value) => ({ value, label: String(value) }));

function clipboardNote({ menuBarStats, clipboardHistory, clipboardSize }: Settings): string {
  if (!menuBarStats) return 'Needs the numbers in the menu bar';
  return clipboardHistory ? `On: the last ${clipboardSize} things you copied, beside the tiles` : 'Off: Joy never looks at the clipboard';
}

export function Appearance({ settings, dark, set }: { settings: Settings; dark: boolean; set: (patch: Partial<Settings>) => void }): ReactElement {
  const shade = dark ? 'dark' : 'light';
  return <>
    <Card>
      <Row title="Mode"><Choice name="Mode" kind="segments" options={MODES} chosen={settings.mode} choose={(mode) => set({ mode })} /></Row>
      <Row title="Theme"><Choice name="Theme" kind="themes" chosen={settings.theme} choose={(theme) => set({ theme })}
        options={Object.entries(THEMES).map(([value, theme]) => ({ value, label: theme.label, look: <ThemePicture palette={theme[shade]} /> }))} /></Row>
      <Row title="Accent"><Choice name="Accent" kind="accents" chosen={settings.accent} choose={(accent) => set({ accent })}
        options={Object.entries(ACCENTS).map(([value, accent]) => ({ value, label: accent.label, look: <i style={{ color: accent[shade] }} aria-hidden="true" /> }))} /></Row>
    </Card>
    <Card title="Sidebar">
      <label className="switch"><Row title="Sky in the sidebar" note={settings.sky ? 'On: the sky outside fills the strip, and moves with the weather logo' : 'Off: a plain strip, and the weather logo stands still'}>
        <input type="checkbox" role="switch" checked={settings.sky} onChange={(event) => set({ sky: event.target.checked })} />
      </Row></label>
      <label className="switch"><Row title="Hide the sidebar by itself" note={settings.hideSidebar ? 'On: move the cursor to the right edge to see it' : 'Off: always there'}>
        <input type="checkbox" role="switch" checked={settings.hideSidebar} onChange={(event) => set({ hideSidebar: event.target.checked })} />
      </Row></label>
      <CityPicker city={settings.city} choose={(city) => set({ city })} />
    </Card>
    <Card title="This Mac">
      <label className="switch"><Row title="Show the Mac’s numbers in the menu bar" note="CPU, RAM, GPU and network. Off also hides the tiles.">
        <input type="checkbox" role="switch" checked={settings.menuBarStats} onChange={(event) => set({ menuBarStats: event.target.checked })} />
      </Row></label>
      <label className="switch"><Row title="Keep a clipboard history" note={clipboardNote(settings)}>
        <input type="checkbox" role="switch" checked={settings.menuBarStats && settings.clipboardHistory} disabled={!settings.menuBarStats} onChange={(event) => set({ clipboardHistory: event.target.checked })} />
      </Row></label>
      {settings.menuBarStats && settings.clipboardHistory && <Row title="How many to keep" note="Fewer forgets the oldest at once"><Choice name="How many to keep" kind="segments" options={CLIPBOARD_SIZES} chosen={settings.clipboardSize} choose={(clipboardSize) => set({ clipboardSize })} /></Row>}
      <label className="switch"><Row title="Show graphs above the terminal" note="CPU, RAM and network">
        <input type="checkbox" role="switch" checked={settings.terminalGraphs} onChange={(event) => set({ terminalGraphs: event.target.checked })} />
      </Row></label>
      <label className="switch"><Row title="Tell me when the Mac is under heavy pressure" note="Joy’s card stays until you click Dismiss">
        <input type="checkbox" role="switch" checked={settings.pressureAlert} onChange={(event) => set({ pressureAlert: event.target.checked })} />
      </Row></label>
    </Card>
    <Card title="App">
      <OpenAtLogin />
      <Row title="App icon" note="Also chooses the update animation"><Choice name="App icon" kind="icons" chosen={settings.icon} choose={(icon) => set({ icon })}
        options={(Object.keys(APP_ICONS) as Settings['icon'][]).map((value) => ({ value, label: APP_ICONS[value].label, look: <img src={APP_ICONS[value].image} alt="" width="54" height="54" /> }))} /></Row>
    </Card>
    <p className="setting-note">Weather by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, CC BY 4.0</p>
  </>;
}
