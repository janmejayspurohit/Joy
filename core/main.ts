import { join } from 'node:path';
import { ClaudeMessages } from './claudeMessages.ts';
import { CONTROL_DIR, DB_PATH, HOME, PREVIEW_ROOTS, ensureDirs } from './paths.ts';
import { PreviewRegistry, startPreviewControl } from './preview.ts';
import { findChat, previewOwner } from './previewTerminal.ts';
import { PtyClient } from './ptyclient.ts';
import { startCoreServer, type ClientMessage } from './server.ts';
import { SettingsStore, type Settings } from './settings.ts';
import { typeIntoTerminal } from './terminalSessions.ts';

ensureDirs();
const settings = new SettingsStore(DB_PATH);
const claude = new ClaudeMessages(typeIntoTerminal);
const preview = new PreviewRegistry(PREVIEW_ROOTS, (pid) => claude.forget(pid));

const server = await startCoreServer({
  port: Number(process.env.JOY_PORT ?? 0),
  token: String(process.env.JOY_TOKEN ?? ''),
  preview,
  openPty: (reply) => new PtyClient(reply),
  hello: () => ({ settings: settings.get(), home: HOME }),
  onClient: function onClient(m: ClientMessage): void {
    if (m.t === 'settings.update' && typeof m.patch === 'object' && m.patch) {
      server.broadcast({ t: 'settings', settings: settings.update(m.patch as Partial<Settings>) });
    }
  },
});

const previewControl = await startPreviewControl(join(CONTROL_DIR, 'preview.sock'), preview, function publish(gallery) {
  server.broadcast({ t: 'preview', preview: gallery, previews: preview.all() });
}, async (caller) => previewOwner(await findChat(caller), claude)).catch(function previewUnavailable(): undefined {
  console.warn('Joy could not start local previews.');
  return undefined;
});

console.info('Core is up.');

process.parentPort.once('message', function stop() {
  preview.close();
  void Promise.resolve(previewControl?.close()).finally(function done() {
    settings.close();
    process.exit(0);
  });
});
process.parentPort.postMessage({ port: server.port, openFullScreen: settings.get().openFullScreen });
