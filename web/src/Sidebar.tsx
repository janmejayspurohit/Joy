import type { ReactElement } from 'react';
import { OrbArt } from './brand/OrbArt.tsx';
import { GearIcon } from './icons.tsx';
import { PreviewControl } from './preview/PreviewControl.tsx';
import type { SettingsTab } from './settings/Settings.tsx';
import { StayAwake } from './StayAwake.tsx';
import { downloaded, type UpdateState } from './updates.ts';
import type { Conditions } from './weather/conditions.ts';
import { SkyStrip } from './weather/SkyStrip.tsx';
import { useSky, WeatherBar } from './weather/WeatherBar.tsx';
import type { AppIcon } from '../../core/settings.ts';

type Props = {
  connected: boolean; conditions?: Conditions; showSky: boolean; light: boolean;
  freshPreviews: number; answerOnItsWay: boolean; openPreviews: () => void; settingsReady: boolean; openSettings: (tab?: SettingsTab) => void;
  update?: UpdateState; icon?: AppIcon;
};

// Only an update someone asked for shows here.
function UpdateRing({ update, icon }: { update: UpdateState; icon?: AppIcon }): ReactElement | null {
  const ends = ['ready', 'installing'].includes(update.status);
  const percent = update.status === 'failed' ? 100 : ends ? 38 : downloaded(update);
  if (percent === undefined) return null;
  return <svg className="update-ring" viewBox="0 0 36 36" data-icon={icon} data-failed={update.status === 'failed' ? '' : undefined} data-ends={ends ? '' : undefined} data-leaving={update.leaving ? '' : undefined} aria-hidden="true">
    <circle cx="18" cy="18" r="16.5" /><circle cx="18" cy="18" r="16.5" pathLength="100" strokeDasharray={`${percent} 100`} />
  </svg>;
}

function settingsTitle(update: UpdateState | undefined): string {
  if (update?.status === 'ready') return `Settings: Joy ${update.next} is ready`;
  if (!update?.asked) return 'Settings';
  if (update.status === 'failed') return 'Settings: the update did not work';
  const percent = downloaded(update);
  return percent === undefined ? 'Settings' : `Settings: the update is at ${percent}%`;
}

export function Sidebar({ connected, conditions, showSky, light, freshPreviews, answerOnItsWay, openPreviews, settingsReady, openSettings, update, icon }: Props): ReactElement {
  const title = settingsTitle(update);
  const sky = useSky(conditions, light);
  const summary = conditions?.weather?.summary ?? '';
  return (
    <aside className="sidebar" data-sky={sky && showSky ? '' : undefined}>
      {sky && (showSky ? <SkyStrip sky={sky} summary={summary} /> : <WeatherBar scene={sky.scene} summary={summary} />)}
      <PreviewControl fresh={freshPreviews} onItsWay={answerOnItsWay} onClick={openPreviews} />
      {freshPreviews > 0 && <i className="sidebar-news" aria-hidden="true" />}
      <div className="app-controls">
        {!connected && <span className="reconnect" role="status" title="Core is restarting…"><span className="sr-only">Core is restarting…</span></span>}
        <StayAwake />
        <button type="button" className="icon settings-button" aria-haspopup="dialog" disabled={!settingsReady} onClick={() => openSettings(title === 'Settings' ? undefined : 'updates')} title={title}>
          <GearIcon />{update?.asked && <UpdateRing update={update} icon={icon} />}{update?.status === 'ready' && <span className="update-badge" aria-hidden="true">1</span>}<span className="sr-only">{title}</span>
        </button>
        <div className="brand-orb" aria-hidden="true"><OrbArt /></div>
      </div>
    </aside>
  );
}
