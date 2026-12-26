import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import electron from 'electron';
import { APP_DIR, buildApp, buildServices } from '../scripts/build.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));

// Runs the real service manager, page server, Core and daemon inside Electron. No window shows.
const SETUP = `
import { app, BrowserWindow, ipcMain, net } from 'electron';
import { writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { Services } from '${REPO}shell/services.ts';
import { readTerminalMetrics } from '${REPO}shell/terminalMetrics.ts';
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
app.dock?.hide();
ensureDirs();
app.setPath('userData', join(process.env.JOY_HOME, 'browser'));
registerUiScheme();
function scenario(steps) {
  app.whenReady().then(steps).catch((error) => { result.error = String(error?.stack ?? error); }).finally(() => {
    writeFileSync(join(process.env.JOY_HOME, 'result.json'), JSON.stringify(result));
    app.exit(0);
  });
}
`;

const RESTARTS = `
scenario(async () => {
  serveUi(process.env.WEB);
  const status = async (url) => (await net.fetch(url)).status;
  result.page = await (await net.fetch('joy://app/')).text();
  result.outside = [await status('joy://app/..%2fsecret.txt'), await status('joy://other/index.html')];

  const services = new Services(process.env.APP_DIR);
  const link = await services.start();
  result.openFullScreen = link.openFullScreen;
  result.hello = await hello(link);
  await terminals({ op: 'open', id: 'kept', cmd: 'sleep 60' });

  services.restartCore();
  await wait(100);
  result.afterCoreRestart = await until(() => hello(link));
  result.keptAfterCoreRestart = await terminals();

  services.stop({ keepTerminals: true });
  await wait(300);
  result.keptAfterWindowRestart = await terminals();
  const next = new Services(process.env.APP_DIR);
  await next.start();
  result.adopted = await terminals();
  next.stop({ keepTerminals: false });
  await wait(300);
  result.daemonAfterQuit = await terminals().then(() => 'running', () => 'stopped');
});
`;

const WINDOW = `
scenario(async () => {
  serveUi(join(process.env.APP_DIR, 'web'));
  ipcMain.handle('terminal-metrics', readTerminalMetrics);
  const services = new Services(process.env.APP_DIR);
  const { port, token } = await services.start();
  const { webContents } = new BrowserWindow({ show: false, width: 1560, height: 980, webPreferences: {
    preload: join(process.env.APP_DIR, 'preload.cjs'), contextIsolation: true, sandbox: true,
    additionalArguments: ['--joy-ui-origin=joy://app', '--joy-port=' + port, '--joy-token=' + token],
  } });
  webContents.on('console-message', ({ level, message }) => { if (level === 'error') console.error(message); });
  await webContents.loadURL('joy://app/');
  const count = (selector) => webContents.executeJavaScript('document.querySelectorAll(' + JSON.stringify(selector) + ').length');
  await until(async () => await count('.term-pane') && (await terminals()).length).catch(() => undefined);
  result.graphs = await count('.terminal-metric canvas');
  result.panes = await count('.term-pane');
  const [id] = await terminals();
  result.terminals = (await terminals()).length;
  await terminals({ op: 'write', id, data: process.env.PROGRAM + '\\r' });
  const screen = () => webContents.executeJavaScript('document.querySelector(".xterm-rows")?.textContent ?? ""');
  const shows = (text) => until(async () => (await screen()).includes(text)).then(() => true, () => false);
  result.drawn = await shows('update 40000');
  webContents.reload();
  result.replayed = await shows('update 40000');
  result.redrawn = await shows('drawn once');

  let dictation;
  ipcMain.on('ear-start', (_event, id) => { dictation = id; });
  webContents.send('ear-space-shortcut', 'double-space');
  await until(async () => dictation);
  const box = (selector) => webContents.executeJavaScript('(({ top, bottom, height }) => ({ top, bottom, height }))(document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect())');
  const card = await box('.term-dictation-card');
  webContents.send('ear', { id: dictation, type: 'text', final: false, text: 'words that wrap over many lines '.repeat(60) });
  const transcript = await box('.term-dictation-transcript');
  await until(async () => { const words = await box('.term-dictation-transcript p'); return words.top < transcript.top && words.bottom === transcript.bottom; });
  result.linesMoveUp = transcript.bottom < card.top && (await box('.term-dictation-card')).top === card.top;
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

// Like Claude Code, it draws its frame once and then only what changes, until the terminal's size changes.
const FULL_SCREEN_PROGRAM = `
const frame = () => process.stdout.write('\\x1b[3;1Hdrawn once');
process.stdout.write('\\x1b[?1049h');
frame();
process.stdout.on('resize', frame);
for (let i = 1; i <= 40000; i += 1) process.stdout.write('\\x1b[1;1Hupdate ' + i + ' '.repeat(60));
setInterval(() => {}, 1000);
`;

async function runInElectron(t, steps, env = {}) {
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

test('Core and the terminals survive the restarts they should, and a quit ends everything', { timeout: 20000 }, async (t) => {
  const web = mkdtempSync(join(tmpdir(), 'joy-web-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  writeFileSync(join(web, 'index.html'), 'the page');
  writeFileSync(join(tmpdir(), 'secret.txt'), 'secret');
  t.after(() => rmSync(join(tmpdir(), 'secret.txt'), { force: true }));
  await buildServices();
  const { result } = await runInElectron(t, RESTARTS, { WEB: web });
  assert.deepEqual(result, {
    page: 'the page', outside: [404, 404], openFullScreen: true, hello: 'hello', afterCoreRestart: 'hello',
    keptAfterCoreRestart: ['kept'], keptAfterWindowRestart: ['kept'], adopted: ['kept'], daemonAfterQuit: 'stopped',
  });
});

test('the built window draws its graphs, a full-screen program is whole again after a reload, and dictated lines move up', { timeout: 40000 }, async (t) => {
  await buildApp();
  const program = join(mkdtempSync(join(tmpdir(), 'joy-program-')), 'program.mjs');
  t.after(() => rmSync(dirname(program), { recursive: true, force: true }));
  writeFileSync(program, FULL_SCREEN_PROGRAM);
  const { result, errors } = await runInElectron(t, WINDOW, { PROGRAM: `'${process.execPath}' '${program}'` });
  assert.deepEqual(result, { graphs: 3, panes: 1, terminals: 1, drawn: true, replayed: true, redrawn: true, linesMoveUp: true }, errors);
});
