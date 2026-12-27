import type { ReactElement } from 'react';
import { OrbArt } from './brand/OrbArt.tsx';
import { GearIcon, SidebarIcon } from './icons.tsx';
import { PreviewControl } from './preview/PreviewControl.tsx';
import type { SettingsTab } from './settings/Settings.tsx';
import { StayAwake } from './StayAwake.tsx';
import type { Conditions } from './weather/conditions.ts';
import { WeatherBar } from './weather/WeatherBar.tsx';

type Props = {
  open: boolean; toggle: () => void; connected: boolean; conditions?: Conditions;
  freshPreviews: number; answerOnItsWay: boolean; openPreviews: () => void; settingsReady: boolean; openSettings: (tab?: SettingsTab) => void;
};

export function Sidebar({ open, toggle, connected, conditions, freshPreviews, answerOnItsWay, openPreviews, settingsReady, openSettings }: Props): ReactElement {
  const label = open ? 'Collapse sidebar' : 'Expand sidebar';
  return (
    <aside className="sidebar" data-open={open ? '' : undefined}>
      <WeatherBar conditions={conditions} expanded={open} />
      <button type="button" className="icon side-toggle" title={`${label} (⇧⌘↩)`} aria-expanded={open} onClick={toggle}>
        <SidebarIcon /><span className="sr-only">{label}</span>
      </button>
      <div className="side-body">{!open && <PreviewControl fresh={freshPreviews} onItsWay={answerOnItsWay} onClick={openPreviews} />}</div>
      <div className="app-controls">
        {!connected && <span className="reconnect" role="status" title="Core is restarting…"><span className="sr-only">Core is restarting…</span></span>}
        <StayAwake openPermissions={() => openSettings('permissions')} />
        {open && <PreviewControl expanded fresh={freshPreviews} onItsWay={answerOnItsWay} onClick={openPreviews} />}
        <button type="button" className="app-utility icon" aria-haspopup="dialog" disabled={!settingsReady} onClick={() => openSettings()} title="Settings">
          <GearIcon /><span className="app-utility-label">Settings</span>
        </button>
        <div className="brand-signature">
          <div className="brand-orb" aria-hidden="true">
            <OrbArt />
          </div>
          <span className="brand-name">Joy</span>
        </div>
      </div>
    </aside>
  );
}
