import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { Settings } from '../client.ts';
import type { Microphones, PermissionStatus } from '../permissions.ts';
import { MicrophonePicker } from './MicrophonePicker.tsx';
import { Card, Row, Status } from './rows.tsx';

const STATUS: Record<PermissionStatus, string> = { granted: 'Allowed', denied: 'Not allowed', 'not-determined': 'Not asked yet', unknown: 'Could not check' };

export function Permissions({ settings, set }: { settings: Settings; set: (patch: Partial<Settings>) => void }): ReactElement {
  const [access, setAccess] = useState<PermissionStatus>();
  const [microphones, setMicrophones] = useState<Microphones>();
  const check = useCallback(function check(): void {
    void window.joyEar?.microphones?.().then(setMicrophones);
    void window.joyEar?.access?.().then(setAccess);
  }, []);
  useEffect(function checkOnReturn() {
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [check]);
  if (!access) return <p className="setting-note" role="status">Checking…</p>;
  const granted = access === 'granted';
  const unplugged = granted && microphones?.devices.length === 0;
  return <>
    <Card>
      <Row title="Microphone" note="Dictation: press Space twice and talk.">
        <Status good={granted && !unplugged}>{unplugged ? 'No microphone connected' : STATUS[access]}</Status>
        {!granted && <button type="button" aria-label="Fix Microphone" onClick={() => void window.joyEar?.allow?.().then(setAccess)}>{access === 'not-determined' ? 'Allow…' : 'Fix…'}</button>}
      </Row>
      {granted && microphones && microphones.devices.length > 0 && <MicrophonePicker microphones={microphones} chosen={settings.microphone} choose={(microphone) => set({ microphone })} />}
    </Card>
    <p className="setting-note">Joy needs no other permission. macOS can still ask in Joy’s name when a program in a terminal wants something, such as your Desktop folder.</p>
  </>;
}
