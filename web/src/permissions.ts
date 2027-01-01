import type { Microphone } from '../../core/settings.ts';

export type PermissionStatus = 'granted' | 'denied' | 'not-determined' | 'unknown';
/** Blocked: switched on in Joy, but off in System Settings. */
export type AtLogin = 'on' | 'off' | 'blocked';
export type Microphones = { defaultName?: string; devices: Microphone[] };
