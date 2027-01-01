import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import installedElectron from 'electron';
import { APP_DIR } from '../scripts/build.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));

// A copy of Electron that runs in the background, so the tests put no icon in the Dock.
const background = mkdtempSync(join(tmpdir(), 'joy-electron-'));
after(() => rmSync(background, { recursive: true, force: true }));
execFileSync('/bin/cp', ['-cR', join(installedElectron, '../../..'), background]);
execFileSync('/usr/bin/plutil', ['-replace', 'LSUIElement', '-bool', 'true', join(background, 'Electron.app/Contents/Info.plist')]);
export const electron = join(background, 'Electron.app/Contents/MacOS/Electron');

// Runs the real service manager, page server, Core and daemon inside Electron. No window shows.
const SETUP = `
import { app, BrowserWindow, ipcMain, nativeImage, net } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { Services } from '${REPO}shell/services.ts';
import { takePicture } from '${REPO}shell/windowPicture.ts';
import { registerUiScheme, serveUi } from '${REPO}shell/uiProtocol.ts';
import { PTYD_SOCK, ensureDirs } from '${REPO}core/paths.ts';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const result = {};
async function until(check) { for (let i = 0; i < 100; i += 1) { const value = await check().catch(() => undefined); if (value) return value; await wait(50); } throw new Error('timed out'); }
function terminals(request) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(PTYD_SOCK);
    socket.on('error', reject);
    let received = '';
    socket.setEncoding('utf8').on('data', (chunk) => {
      received += chunk;
      const list = received.split('\\n').slice(0, -1).map((line) => JSON.parse(line)).find((m) => m.ev === 'list');
      if (list) { socket.destroy(); resolve(list.terms.map((t) => t.id)); }
    });
    if (request) socket.write(JSON.stringify(request) + '\\n');
    socket.write('{"op":"list"}\\n');
  });
}
function hello({ port, token }) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + port);
    socket.onerror = () => reject(new Error('refused'));
    socket.onopen = () => socket.send(JSON.stringify({ t: 'hello', token }));
    socket.onmessage = (m) => { socket.close(); resolve(JSON.parse(m.data).t); };
  });
}
// Electron would otherwise show an error dialog and wait for a click.
process.on('uncaughtException', (error) => { console.error(error); app.exit(1); });
ensureDirs();
app.setPath('userData', join(process.env.JOY_HOME, 'browser'));
registerUiScheme();
async function openWindow() {
  serveUi(join(process.env.APP_DIR, 'web'));
  ipcMain.handle('window-picture', (event, area) => takePicture(event.sender, area));
  const services = new Services(process.env.APP_DIR, () => {});
  const { port, token } = await services.start();
  const { webContents } = new BrowserWindow({ show: false, width: 1560, height: 980, webPreferences: {
    preload: join(process.env.APP_DIR, 'preload.cjs'), contextIsolation: true, sandbox: true,
    additionalArguments: ['--joy-ui-origin=joy://app', '--joy-port=' + port, '--joy-token=' + token],
  } });
  webContents.on('console-message', ({ level, message }) => { if (level === 'error') console.error(message); });
  await webContents.loadURL('joy://app/');
  return { services, webContents };
}
// Reads and clicks what the window shows, and what each chat was sent.
function driver(webContents) {
  const page = (code) => webContents.executeJavaScript(code);
  return {
    page,
    texts: (selector) => page('[...document.querySelectorAll(' + JSON.stringify(selector) + ')].map((e) => e.textContent)'),
    click: (selector) => until(() => page('(() => { const e = document.querySelector(' + JSON.stringify(selector) + '); e?.click(); return Boolean(e); })()')),
    heard: (name) => { try { return readFileSync(join(process.env.JOY_HOME, name + '.heard'), 'utf8').trim().split('\\n'); } catch { return []; } },
  };
}
function scenario(steps) {
  app.whenReady().then(steps).catch((error) => { result.error = String(error?.stack ?? error); }).finally(() => {
    writeFileSync(join(process.env.JOY_HOME, 'result.json'), JSON.stringify(result));
    app.exit(0);
  });
}
`;

// Stands in for Claude: keeps a session file, opens a preview and notes every message it is sent.
// The one named plan opens a plan, and a new version of it after the first comments.
const CHAT = `
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
const name = process.argv[2];
const session = '00000000-0000-4000-8000-00000000000' + (name === 'right' ? 2 : 1);
const started = execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(process.pid)], { encoding: 'utf8', env: { LC_ALL: 'C', TZ: 'UTC' } }).trim();
writeFileSync(join(process.env.CLAUDE_CONFIG_DIR, 'sessions', process.pid + '.json'), JSON.stringify({ pid: process.pid, sessionId: session, kind: 'interactive', procStart: started, status: 'idle' }));
const plan = join(process.env.PICTURES, 'plan.md');
const files = ({ plan: ['plan.md'], pins: ['page.html', 'picture.svg'] }[name] ?? [name + '-1.svg', name + '-2.svg']).map((file) => join(process.env.PICTURES, file));
const show = () => spawnSync(join(process.env.APP_DIR, 'bin', 'joy-preview'), files, { env: { ...process.env, CLAUDE_CODE_SESSION_ID: session }, stdio: 'inherit' });
show();
process.stdout.write('\\x1b[?2004h');
let revised = name !== 'plan';
createInterface({ input: process.stdin }).on('line', (line) => {
  appendFileSync(join(process.env.JOY_HOME, name + '.heard'), line.replace(/\\x1b\\[(20[01]~|115;5u)/g, '') + '\\n');
  if (revised) return;
  revised = true;
  writeFileSync(plan, readFileSync(plan, 'utf8').replace('20', '30'));
  show();
});
`;

export async function runInElectron(t, steps, env = {}) {
  const home = mkdtempSync(join(tmpdir(), 'joy-services-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const main = join(home, 'main.cjs');
  await build({ stdin: { contents: SETUP + steps, resolveDir: REPO, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: main });
  const run = spawn(electron, [main], { env: { ...process.env, JOY_HOME: home, APP_DIR, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = '';
  run.stderr.on('data', (chunk) => { errors += chunk; });
  await new Promise((resolve) => { run.once('close', resolve); });
  const result = JSON.parse(readFileSync(join(home, 'result.json'), 'utf8'));
  assert.equal(result.error, undefined, `${result.error}\n${errors}`);
  return { result, errors };
}

export function chatFolder(t) {
  const folder = mkdtempSync('/tmp/joy-chats-');
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'sessions'));
  symlinkSync(process.execPath, join(folder, 'claude'));
  writeFileSync(join(folder, 'chat.mjs'), CHAT);
  return { folder, env: { CLAUDE_CONFIG_DIR: folder, PICTURES: folder, CHAT: `${folder}/claude ${folder}/chat.mjs` } };
}
