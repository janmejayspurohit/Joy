import { useEffect, useState, type ReactElement } from 'react';
import type { AtLogin } from '../permissions.ts';
import { Row } from './rows.tsx';

const NOTES: Record<AtLogin, string> = {
  off: 'Off: Joy waits until you open it',
  on: 'On: Joy opens by itself after you start the Mac and log in',
  blocked: 'macOS is blocking this. Turn Joy on under Login Items.',
};

export function OpenAtLogin(): ReactElement | null {
  const [state, setState] = useState<AtLogin>();
  useEffect(function checkOnReturn() {
    const check = (): void => void window.joy?.atLogin?.().then(setState);
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);
  // A copy of Joy that runs from source cannot open at login.
  if (!state) return null;
  return <label className="switch"><Row title="Open Joy when the Mac starts" note={NOTES[state]}>
    {state === 'blocked' && <button type="button" onClick={() => window.joy?.showLoginItems?.()}>Open Login Items…</button>}
    <input type="checkbox" role="switch" aria-label="Open Joy when the Mac starts" checked={state !== 'off'} onChange={(event) => void window.joy?.setAtLogin?.(event.target.checked).then(setState)} />
  </Row></label>;
}
