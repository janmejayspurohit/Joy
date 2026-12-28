import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import type { UpdateState } from '../updates.ts';

const BUSY = new Set(['checking', 'downloading', 'installing']);

function describe({ status, next, percent, problem }: UpdateState): string {
  switch (status) {
    case 'checking': return 'Checking…';
    case 'latest': return 'You have the latest version.';
    case 'downloading': return `Downloading Joy ${next}… ${percent}%`;
    case 'ready': return `Joy ${next} is downloaded. It installs by itself when your screen locks or you quit Joy.`;
    case 'installing': return `Installing Joy ${next}…`;
    case 'key': return problem ?? 'Joy’s releases on GitHub are private, so Joy needs a key to read them.';
    case 'failed': return `The update did not work. ${problem ?? ''}`;
    default: return 'Joy looks for updates by itself, at most twice a day.';
  }
}

function UpdateKey({ save }: { save: (key: string) => void }): ReactElement {
  const [key, setKey] = useState('');
  function submit(event: FormEvent): void {
    event.preventDefault();
    save(key.trim());
    setKey('');
  }
  return <form className="update-key" onSubmit={submit}>
    <label>GitHub key<input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)} /></label>
    <button type="submit" disabled={!key.trim()}>Save</button>
    <p className="muted">Make one under <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained tokens</a>: only the Joy repository, Contents set to read-only. It is kept in this Mac’s keychain.</p>
  </form>;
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
    {status === 'key' && <UpdateKey save={(key) => window.joyUpdates?.setKey(key)} />}
    <button type="button" disabled={BUSY.has(status)} onClick={() => window.joyUpdates?.update()}>{status === 'ready' ? 'Install now' : 'Check for updates'}</button>
    <p className="muted">Checking here installs a new version at once. Joy restarts for a moment and your terminals keep running.</p>
  </fieldset>;
}
