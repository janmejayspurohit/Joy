import { useEffect, useState, type ReactElement } from 'react';
import type { UpdateState } from '../updates.ts';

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

export function Updates(): ReactElement {
  const [state, setState] = useState<UpdateState>();
  useEffect(function follow() {
    const updates = window.joyUpdates;
    void updates?.state().then((current) => setState((latest) => latest ?? current));
    return updates?.onState(setState);
  }, []);
  if (!state) return <p className="muted">This copy of Joy runs from source and does not update itself.</p>;
  const { version, status } = state;
  return <fieldset className="updates"><legend>Joy {version}</legend>
    <p role="status">{describe(state)}</p>
    <button type="button" disabled={BUSY.has(status)} onClick={() => window.joyUpdates?.update()}>{status === 'ready' ? 'Install now' : 'Check for updates'}</button>
    <p className="muted">Checking here installs a new version at once. Joy restarts for a moment and your terminals keep running.</p>
  </fieldset>;
}
