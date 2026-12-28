import type { ReactElement } from 'react';
import { OrbArt } from './brand/OrbArt.tsx';
import { GearIcon } from './icons.tsx';
import { PreviewControl } from './preview/PreviewControl.tsx';
import type { SettingsTab } from './settings/Settings.tsx';
import { StayAwake } from './StayAwake.tsx';
import type { Conditions } from './weather/conditions.ts';
import { WeatherBar } from './weather/WeatherBar.tsx';

type Props = {
  connected: boolean; conditions?: Conditions;
  freshPreviews: number; answerOnItsWay: boolean; openPreviews: () => void; settingsReady: boolean; openSettings: (tab?: SettingsTab) => void;
};

export function Sidebar({ connected, conditions, freshPreviews, answerOnItsWay, openPreviews, settingsReady, openSettings }: Props): ReactElement {
  return (
    <aside className="sidebar">
      <WeatherBar conditions={conditions} />
      <PreviewControl fresh={freshPreviews} onItsWay={answerOnItsWay} onClick={openPreviews} />
      <div className="app-controls">
        {!connected && <span className="reconnect" role="status" title="Core is restarting…"><span className="sr-only">Core is restarting…</span></span>}
        <StayAwake openPermissions={() => openSettings('permissions')} />
        <button type="button" className="icon" aria-haspopup="dialog" disabled={!settingsReady} onClick={() => openSettings()} title="Settings">
          <GearIcon /><span className="sr-only">Settings</span>
        </button>
        <div className="brand-orb" aria-hidden="true"><OrbArt /></div>
      </div>
    </aside>
  );
}
