import { shell, systemPreferences } from 'electron';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Microphones, Permission, Permissions } from '../web/src/permissions.ts';

const run = promisify(execFile);
const CHECK_TIMEOUT_MS = 5000;
const PROMPT_TIMEOUT_MS = 120_000;
const PANES: Record<Permission, string> = {
  microphone: 'Privacy_Microphone',
  inputMonitoring: 'Privacy_ListenEvent',
  accessibility: 'Privacy_Accessibility',
  automation: 'Privacy_Automation',
  location: 'Privacy_LocationServices',
};

async function read<T>(helper: string, argument: string): Promise<T | undefined> {
  try {
    const { stdout } = await run(helper, [argument], { timeout: CHECK_TIMEOUT_MS });
    return JSON.parse(stdout) as T;
  } catch (error) {
    console.warn('Joy could not check permissions:', error instanceof Error ? error.message : error);
    return undefined;
  }
}

// Only looks. Nothing here makes macOS show a prompt.
export async function checkPermissions(bin: string): Promise<Permissions> {
  const [ear, locate] = await Promise.all(['joy-ear', 'joy-locate'].map((helper) => read<Partial<Permissions>>(join(bin, helper), '--permissions')));
  const microphone = systemPreferences.getMediaAccessStatus('microphone');
  return {
    microphone: microphone === 'restricted' ? 'denied' : microphone,
    accessibility: systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'denied',
    inputMonitoring: 'unknown', automation: 'unknown', location: 'unknown',
    ...ear, ...locate,
  };
}

export function listMicrophones(bin: string): Promise<Microphones | undefined> {
  return read(join(bin, 'joy-ear'), '--microphones');
}

function prompt(bin: string, permission: Permission): Promise<unknown> {
  if (permission === 'microphone') return systemPreferences.askForMediaAccess('microphone');
  const [helper, args] = permission === 'location' ? ['joy-locate', []] : ['joy-ear', ['--request', permission]];
  return run(join(bin, helper), args, { timeout: PROMPT_TIMEOUT_MS });
}

// macOS asks only once. After a refusal the switch in System Settings is the only way back.
export async function fixPermission(bin: string, permission: Permission): Promise<void> {
  const status = (await checkPermissions(bin))[permission];
  if (status === 'granted') return;
  if (status === 'not-determined') {
    // A refusal is an answer too; the check that follows reports it.
    await prompt(bin, permission).catch(() => undefined);
    return;
  }
  // Asking puts Joy in the Accessibility list, so there is a switch to turn on.
  if (permission === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true);
  await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${PANES[permission]}`);
}
