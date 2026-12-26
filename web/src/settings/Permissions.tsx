import { Fragment, useCallback, useEffect, useState, type ReactElement } from 'react';
import type { Settings } from '../client.ts';
import { PERMISSIONS, type Microphones, type Permission, type Permissions as Statuses, type PermissionStatus } from '../permissions.ts';
import { CityPicker } from './CityPicker.tsx';
import { MicrophonePicker } from './MicrophonePicker.tsx';

const STATUS: Record<PermissionStatus, string> = { granted: 'Allowed', denied: 'Not allowed', 'not-determined': 'Not asked yet', unknown: 'Could not check' };
const NAMES = Object.keys(PERMISSIONS) as Permission[];

function summary(statuses: Statuses | undefined): string {
  if (!statuses) return 'Checking…';
  const missing = NAMES.filter((name) => statuses[name] !== 'granted').length;
  if (missing === 0) return 'Joy has every permission it uses.';
  return missing === 1 ? '1 permission needs attention.' : `${missing} permissions need attention.`;
}

export function Permissions({ settings, set }: { settings: Settings; set: (patch: Partial<Settings>) => void }): ReactElement {
  const [statuses, setStatuses] = useState<Statuses>();
  const [microphones, setMicrophones] = useState<Microphones>();
  const check = useCallback(function check(): void {
    void window.joyEar?.microphones?.().then(setMicrophones);
    void window.joy?.permissions?.().then((next) => { if (next) setStatuses(next); });
  }, []);
  useEffect(function checkOnReturn() {
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [check]);
  function fix(name: Permission): void {
    void window.joy?.fixPermission?.(name).then((next) => { if (next) setStatuses(next); });
  }
  return (
    <fieldset className="permissions"><legend>macOS permissions</legend>
      <p className="permissions-summary"><span role="status">{summary(statuses)}</span><button type="button" onClick={check}>Check again</button></p>
      {statuses && NAMES.map((name) => {
        const status = statuses[name];
        const unplugged = name === 'microphone' && status === 'granted' && microphones?.devices.length === 0;
        return (
          <Fragment key={name}>
            <div className="permission">
              <div><strong>{PERMISSIONS[name].label}</strong><p className="muted">{PERMISSIONS[name].why}</p></div>
              <span className="permission-status" data-status={unplugged ? 'unplugged' : status}>{unplugged ? 'No microphone connected' : STATUS[status]}</span>
              {status !== 'granted' && <button type="button" aria-label={`Fix ${PERMISSIONS[name].label}`} onClick={() => fix(name)}>{status === 'not-determined' ? 'Allow…' : 'Open System Settings'}</button>}
            </div>
            {name === 'microphone' && status === 'granted' && microphones && microphones.devices.length > 0 && <MicrophonePicker microphones={microphones} chosen={settings.microphone} choose={(microphone) => set({ microphone })} />}
            {name === 'location' && status !== 'granted' && <CityPicker city={settings.city} choose={(city) => set({ city })} />}
          </Fragment>
        );
      })}
    </fieldset>
  );
}
