import type { ReactElement } from 'react';
import { RELEASES } from '../../../core/releases.ts';
import type { Settings } from '../client.ts';
import { downloaded, type UpdateState } from '../updates.ts';
import { UpdateEmblem } from '../updating/UpdateEmblem.tsx';
import { Card, Row } from './rows.tsx';
import { UpdateButton, useLook } from './UpdateButton.tsx';

const BUSY = new Set(['downloading', 'installing']);

function describe({ status, asked, next, percent = 0, size = 0, problem }: UpdateState): string {
  const total = Math.round(size / 1e6);
  switch (status) {
    case 'checking': return 'Looking for a new version…';
    case 'latest': return 'You have the latest version.';
    case 'downloading': return percent === 100 ? 'Checking that it is really from you…' : `Downloading Joy ${next} · ${Math.round(total * percent / 100)} of ${total} MB`;
    case 'ready': return asked ? 'Checked, it is really from you. Joy restarts now.' : `Joy ${next} is downloaded. It installs by itself when your screen locks or you quit Joy.`;
    case 'installing': return 'Joy restarts now. Your terminals keep running.';
    case 'failed': return `The update did not work. ${problem ?? ''}`;
    default: return 'Joy looks for updates by itself, once a day.';
  }
}

function headline(state: UpdateState): string {
  const percent = downloaded(state);
  if (percent !== undefined) return `${percent}%`;
  return state.asked && ['ready', 'installing'].includes(state.status) ? '✓' : `Joy ${state.version}`;
}

function Hero({ icon, state, showNews }: { icon: Settings['icon']; state: UpdateState; showNews: () => void }): ReactElement {
  const look = useLook(state);
  const { shown } = look;
  const { status, asked } = shown;
  const leaving = asked && status === 'ready';
  return (
    <div className="setting-card update-hero">
      <UpdateEmblem state={shown} icon={icon} />
      <div>
        <h3>{headline(shown)}</h3>
        <p role="status">{describe(shown)}</p>
        {status === 'downloading' && <small>You can close Settings. The download goes on.</small>}
        {!BUSY.has(status) && !leaving && <p className="setting-controls"><UpdateButton {...look} />
          <button type="button" onClick={showNews}>Show what’s new</button></p>}
      </div>
    </div>
  );
}

export function Updates({ settings, state, set, showNews }: { settings: Settings; state?: UpdateState; set: (patch: Partial<Settings>) => void; showNews: () => void }): ReactElement {
  if (!state) return <p className="setting-note">This copy of Joy runs from source and does not update itself.</p>;
  return <>
    <Hero icon={settings.icon} state={state} showNews={showNews} />
    <Card title="After an update">
      <label className="switch"><Row title="Hide what’s new" note={settings.hideWhatsNew ? 'On: Joy updates without showing it' : 'Off: it shows once after each update'}>
        <input type="checkbox" role="switch" checked={settings.hideWhatsNew} onChange={(event) => set({ hideWhatsNew: event.target.checked })} />
      </Row></label>
    </Card>
    <Card title="Every version">
      {RELEASES.map(({ version, notes }, index) => <details key={version} open={!index}>
        <summary>Joy {version}<small>{notes.map(({ title }) => title).join(', ')}</small></summary>
        {notes.map(({ title, text }) => <p key={title}><b>{title}.</b> {text}</p>)}
      </details>)}
    </Card>
  </>;
}
