import type { ReactElement } from 'react';
import { RELEASES } from '../../../core/releases.ts';
import type { Settings } from '../client.ts';
import { useUpdateState, type UpdateState } from '../updates.ts';

const BUSY = new Set(['checking', 'downloading', 'installing']);

function describe({ status, next, percent, problem }: UpdateState): string {
  switch (status) {
    case 'checking': return 'Checking…';
    case 'latest': return 'You have the latest version.';
    case 'downloading': return `Downloading Joy ${next}… ${percent}%`;
    case 'ready': return `Joy ${next} is downloaded. It installs by itself when your screen locks or you quit Joy.`;
    case 'installing': return `Installing Joy ${next}…`;
    case 'failed': return `The update did not work. ${problem ?? ''}`;
    default: return 'Joy looks for updates by itself, at most twice a day.';
  }
}

export function Updates({ settings, set, showNews }: { settings: Settings; set: (patch: Partial<Settings>) => void; showNews: () => void }): ReactElement {
  const state = useUpdateState();
  if (!state) return <p className="muted">This copy of Joy runs from source and does not update itself.</p>;
  const { version, status } = state;
  return <fieldset className="updates"><legend>Joy {version}</legend>
    <p role="status">{describe(state)}</p>
    <p className="updates-actions"><button type="button" disabled={BUSY.has(status)} onClick={() => window.joyUpdates?.update()}>{status === 'ready' ? 'Install now' : 'Check for updates'}</button>
      <button type="button" onClick={showNews}>Show what’s new</button></p>
    <p className="muted">Checking here installs a new version at once. Joy restarts for a moment and your terminals keep running.</p>
    <label className="switch"><input type="checkbox" role="switch" checked={settings.hideWhatsNew} onChange={(event) => set({ hideWhatsNew: event.target.checked })} />
      <span>Hide what’s new after an update<small>{settings.hideWhatsNew ? 'On: Joy updates without showing it.' : 'Off: it shows once after each update.'}</small></span></label>
    {RELEASES.map((release, index) => <details key={release.version} open={!index}><summary>{index ? release.version : `What’s new in ${release.version}`}</summary>
      <ul>{release.notes.map(({ title, text }) => <li key={title}><b>{title}.</b> {text}</li>)}</ul></details>)}
  </fieldset>;
}
