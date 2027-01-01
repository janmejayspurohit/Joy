import { join } from 'node:path';
import { ClaudeMessages } from './claudeMessages.ts';
import { CONTROL_DIR, DB_PATH, HOME, PREVIEW_ROOTS, REMOTE_DIR, ensureDirs } from './paths.ts';
import { PreviewRegistry, startPreviewControl, type PreviewGallery } from './preview.ts';
import { findChat, previewOwner } from './previewTerminal.ts';
import { PtyClient, type PtyMessage } from './ptyclient.ts';
import { startRemotePreviews } from './remotePreviews.ts';
import { startCoreServer, type ClientMessage } from './server.ts';
import { SettingsStore, type Settings } from './settings.ts';
import { typeIntoTerminal } from './terminalSessions.ts';

ensureDirs();
const settings = new SettingsStore(DB_PATH);
const claude = new ClaudeMessages(typeIntoTerminal);
const preview = new PreviewRegistry([...PREVIEW_ROOTS, REMOTE_DIR], (pid) => claude.forget(pid));

// The app keeps the Mac awake while terminals print. Every ten seconds is enough for that.
const TELL_PRINTED_MS = 10_000;
let toldPrinted = 0;
function onPty(message: PtyMessage): void {
  if (message.ev !== 'data' || message.replay || Date.now() - toldPrinted < TELL_PRINTED_MS) return;
  toldPrinted = Date.now();
  process.parentPort.postMessage('printed');
}

const server = await startCoreServer({
  port: Number(process.env.JOY_PORT ?? 0),
  token: String(process.env.JOY_TOKEN ?? ''),
  preview,
  openPty: (reply) => new PtyClient((message) => { onPty(message); reply(message); }),
  hello: () => ({ settings: settings.get(), home: HOME }),
  onClient: function onClient(m: ClientMessage): void {
    if (m.t === 'settings.update' && typeof m.patch === 'object' && m.patch) {
      server.broadcast({ t: 'settings', settings: settings.update(m.patch as Partial<Settings>) });
    }
  },
});

function publish(gallery: PreviewGallery): void {
  server.broadcast({ t: 'preview', preview: gallery, previews: preview.all() });
}

const previewControl = await startPreviewControl(join(CONTROL_DIR, 'preview.sock'), preview, publish, async (caller) => previewOwner(await findChat(caller), claude)).catch(function previewUnavailable(): undefined {
  console.warn('Joy could not start local previews.');
  return undefined;
});

const remotePreviews = await startRemotePreviews(CONTROL_DIR, REMOTE_DIR, preview, publish, typeIntoTerminal).catch(function remoteUnavailable(): undefined {
  console.warn('Joy could not start previews over SSH.');
  return undefined;
});

console.info('Core is up.');

process.parentPort.on('message', function command({ data }) {
  if (data === 'waiting-previews') {
    process.parentPort.postMessage({ waiting: preview.all().some(({ answers }) => !answers) });
    return;
  }
  preview.close();
  remotePreviews?.close();
  void Promise.resolve(previewControl?.close()).finally(function done() {
    settings.close();
    process.exit(0);
  });
});
process.parentPort.postMessage({ port: server.port });
