import { shell, systemPreferences } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Microphones, PermissionStatus } from '../web/src/permissions.ts';

const run = promisify(execFile);
const CHECK_TIMEOUT_MS = 5000;

export function microphoneAccess(): PermissionStatus {
  const status = systemPreferences.getMediaAccessStatus('microphone');
  return status === 'restricted' ? 'denied' : status;
}

// macOS asks only once. After a refusal the switch in System Settings is the only way back.
export async function allowMicrophone(): Promise<PermissionStatus> {
  const status = microphoneAccess();
  if (status === 'not-determined') await systemPreferences.askForMediaAccess('microphone');
  else if (status !== 'granted') await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
  return microphoneAccess();
}

export async function listMicrophones(ear: string): Promise<Microphones | undefined> {
  try {
    const { stdout } = await run(ear, ['--microphones'], { timeout: CHECK_TIMEOUT_MS });
    return JSON.parse(stdout) as Microphones;
  } catch (error) {
    console.warn('Joy could not list the microphones:', error instanceof Error ? error.message : error);
    return undefined;
  }
}
