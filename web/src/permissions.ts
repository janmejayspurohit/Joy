import type { Microphone } from '../../core/settings.ts';

export type PermissionStatus = 'granted' | 'denied' | 'not-determined' | 'unknown';
export type Microphones = { defaultName?: string; devices: Microphone[] };
