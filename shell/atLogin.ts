import { app } from 'electron';
import type { AtLogin } from '../web/src/permissions.ts';

const SHOWN: Partial<Record<Electron.LoginItemSettings['status'], AtLogin>> = { enabled: 'on', 'requires-approval': 'blocked' };

/** macOS keeps the choice, so Joy always shows what System Settings says. */
export function atLogin(): AtLogin {
  return SHOWN[app.getLoginItemSettings().status] ?? 'off';
}

export function setAtLogin(openAtLogin: boolean): AtLogin {
  app.setLoginItemSettings({ openAtLogin });
  return atLogin();
}
