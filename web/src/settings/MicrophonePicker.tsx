import type { ReactElement } from 'react';
import type { Microphone } from '../client.ts';
import type { Microphones } from '../permissions.ts';

export function MicrophonePicker({ microphones: { defaultName, devices }, chosen, choose }: { microphones: Microphones; chosen: Microphone | null; choose: (microphone: Microphone | null) => void }): ReactElement {
  const missing = chosen && !devices.some((device) => device.id === chosen.id);
  return (
    <label className="microphone-picker">Listen with
      <select value={chosen?.id ?? ''} onChange={(event) => choose(devices.find((device) => device.id === event.target.value) ?? null)}>
        <option value="">{defaultName ? `System default (${defaultName})` : 'System default'}</option>
        {devices.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}
        {missing && <option value={chosen.id}>{chosen.name} (not connected, using the default)</option>}
      </select>
    </label>
  );
}
