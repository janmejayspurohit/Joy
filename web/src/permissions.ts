import type { Microphone } from '../../core/settings.ts';

export type PermissionStatus = 'granted' | 'denied' | 'not-determined' | 'unknown';

export const PERMISSIONS = {
  microphone: { label: 'Microphone', why: 'Dictation: press Space twice and talk.' },
  inputMonitoring: { label: 'Input Monitoring', why: 'Starting dictation or a recording while another app is in front.' },
  accessibility: { label: 'Accessibility', why: 'Stay awake: the key press that stops apps such as Teams showing you as away.' },
  automation: { label: 'Automation: System Events', why: 'Stay awake: the same key press goes through System Events.' },
  location: { label: 'Location', why: 'Weather where you are. Without it, Joy uses the city you choose.' },
};

export type Microphones = { defaultName?: string; devices: Microphone[] };
export type Permission = keyof typeof PERMISSIONS;
export type Permissions = Record<Permission, PermissionStatus>;
