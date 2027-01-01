import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { SettingsStore } from '../core/settings.ts';
import { APP_DIR } from '../scripts/build.mjs';
import { electron, runInElectron } from './electron.mjs';

const RESTARTS = `
scenario(async () => {
  serveUi(process.env.WEB);
  const status = async (url) => (await net.fetch(url)).status;
  result.page = await (await net.fetch('joy://app/')).text();
  result.outside = [await status('joy://app/..%2fsecret.txt'), await status('joy://other/index.html')];

  const services = new Services(process.env.APP_DIR, () => {});
  const link = await services.start();
  result.hello = await hello(link);
  await terminals({ op: 'open', id: 'kept', cmd: 'sleep 60' });

  services.restartCore();
  await wait(100);
  result.afterCoreRestart = await until(() => hello(link));
  result.keptAfterCoreRestart = await terminals();

  services.stop({ keepTerminals: true });
  await wait(300);
  result.keptAfterWindowRestart = await terminals();
  const next = new Services(process.env.APP_DIR, () => {});
  await next.start();
  result.adopted = await terminals();
  next.stop({ keepTerminals: false });
  await wait(300);
  result.daemonAfterQuit = await terminals().then(() => 'running', () => 'stopped');
});
`;

const WINDOW = `
scenario(async () => {
  const { services, webContents } = await openWindow();
  const count = (selector) => webContents.executeJavaScript('document.querySelectorAll(' + JSON.stringify(selector) + ').length');
  await until(async () => await count('.term-pane') && (await terminals()).length).catch(() => undefined);
  const painted = async (numbers) => {
    const picture = new Promise((resolve) => { ipcMain.once('stats-picture', (_event, png) => resolve(nativeImage.createFromBuffer(Buffer.from(png)).getSize())); });
    webContents.send('stats-numbers', numbers);
    return picture;
  };
  const [quiet, busy] = [await painted({ cpu: 2, ram: 9, gpu: 0, up: 0, down: 40 }), await painted({ cpu: 100, ram: 97, gpu: 64, up: 2.4e6, down: 34e6 })];
  result.menuBar = { height: quiet.height, sameSize: quiet.width === busy.width && quiet.height === busy.height };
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
  let stops = 0;
  ipcMain.on('ear-start', (_event, id) => { dictation = id; });
  ipcMain.on('ear-stop', () => { stops += 1; });
  const space = () => webContents.executeJavaScript("document.querySelector('.xterm-helper-textarea').dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }))");
  for (let i = 0; i < 3; i += 1) await space();
  await until(async () => dictation);
  const box = (selector) => webContents.executeJavaScript('(({ top, bottom, height }) => ({ top, bottom, height }))(document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect())');
  const card = await box('.term-dictation-card');
  webContents.send('ear', { id: dictation, type: 'text', final: false, text: 'words that wrap over many lines '.repeat(60) });
  const transcript = await box('.term-dictation-transcript');
  await until(async () => { const words = await box('.term-dictation-transcript p'); return words.top < transcript.top && words.bottom === transcript.bottom; });
  result.linesMoveUp = transcript.bottom < card.top && (await box('.term-dictation-card')).top === card.top;
  await wait(400);
  result.stopsAfterThreeSpaces = stops;
  await space();
  result.stopsAfterLaterSpace = stops;
  webContents.send('ear', { id: dictation, type: 'status', final: false, text: 'exited' });
  const first = dictation;
  await until(async () => { webContents.send('ear-talk'); await wait(50); return dictation !== first; });
  webContents.send('ear-talk');
  result.talkKeyStops = await until(async () => stops === 2).then(() => true, () => false);
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

// A paste that is too large shows an error over the terminal. It leaves with its button.
const ERROR = `
scenario(async () => {
  const { services, webContents } = await openWindow();
  const { page, texts, click } = driver(webContents);
  await until(async () => (await terminals()).length === 1 && (await texts('.term-pane')).length === 1);
  const terminalTop = () => page("document.querySelector('.term-pane').getBoundingClientRect().top");
  const top = await terminalTop();
  await until(async () => {
    await page("(() => { const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', 'x'.repeat(5 * 1024 * 1024)); document.querySelector('.xterm-helper-textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })); })()");
    return (await texts('.error-banner [role=\\"alert\\"] p')).length;
  });
  result.message = await texts('.error-banner [role=\\"alert\\"] p');
  result.terminalStays = await terminalTop() === top;
  await click('.error-banner [role=\\"alert\\"] button');
  result.leaves = await until(async () => !(await texts('.error-banner')).length);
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

// Runs the real app without showing its window, and notes what it puts in the menu bar.
const OFF_SCREEN = `
const Module = require('node:module');
const { appendFileSync } = require('node:fs');
const electron = require('electron');
class BrowserWindow extends electron.BrowserWindow {
  constructor(options) {
    super(options);
    // A window that was never shown counts as visible to its page.
    this.webContents.on('dom-ready', () => { void this.webContents.executeJavaScript("Object.defineProperty(document, 'hidden', { value: true }); 0"); });
  }
  show() {}
  showInactive() {}
  focus() {}
  // macOS beeps when a hidden app asks for full screen.
  setFullScreen() {}
}
class Tray {
  setTitle(title) { appendFileSync(process.env.MENU_BAR, title + '\\n'); }
  setToolTip() {}
  setImage() {}
  on() {}
  removeAllListeners() {}
  destroy() {}
}
// Presses ⌃⌥Space once the page listens, and again a second later.
function register(key, press) {
  if (key === 'Control+Alt+Space') electron.ipcMain.once('weather-city', () => { setTimeout(press, 500); setTimeout(press, 1500); });
  return true;
}
const load = Module._load;
Module._load = (name, ...rest) => name === 'electron' ? { ...electron, BrowserWindow, Tray, globalShortcut: { register, unregisterAll() {} } } : load(name, ...rest);
require('./main.cjs');
`;

// Hears one phrase and is stopped in the middle of the next.
const EAR = `#!/bin/bash
case "$1" in
  --*) echo '{}' ;;
  *)
    trap 'echo "{\\"type\\":\\"text\\",\\"text\\":\\"The second phrase.\\",\\"final\\":true}"; echo "{\\"type\\":\\"status\\",\\"text\\":\\"stopped\\",\\"final\\":false}"; exit 0' TERM
    echo '{"type":"status","text":"listening","final":false}'
    echo '{"type":"text","text":"The first phrase.","final":true}'
    echo '{"type":"text","text":"The sec","final":false}'
    while :; do sleep 0.05; done ;;
esac
`;

// Is stopped while the speech model is still loading, and would only answer once that is done.
const SLOW_EAR = `#!/bin/bash
case "$1" in
  --*) echo '{}' ;;
  *) trap '' TERM; exec sleep 30 ;;
esac
`;

test('Core and the terminals survive the restarts they should, and a quit ends everything', { timeout: 20000 }, async (t) => {
  const web = mkdtempSync(join(tmpdir(), 'joy-web-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  writeFileSync(join(web, 'index.html'), 'the page');
  writeFileSync(join(tmpdir(), 'secret.txt'), 'secret');
  t.after(() => rmSync(join(tmpdir(), 'secret.txt'), { force: true }));
  const { result } = await runInElectron(t, RESTARTS, { WEB: web });
  assert.deepEqual(result, {
    page: 'the page', outside: [404, 404], hello: 'hello', afterCoreRestart: 'hello',
    keptAfterCoreRestart: ['kept'], keptAfterWindowRestart: ['kept'], adopted: ['kept'], daemonAfterQuit: 'stopped',
  });
});

test('the built window paints the numbers for the menu bar, a full-screen program is whole again after a reload, dictation survives a third space, and ⌃⌥Space starts and stops it', { timeout: 40000 }, async (t) => {
  const program = join(mkdtempSync(join(tmpdir(), 'joy-program-')), 'program.mjs');
  t.after(() => rmSync(dirname(program), { recursive: true, force: true }));
  writeFileSync(program, FULL_SCREEN_PROGRAM);
  const { result, errors } = await runInElectron(t, WINDOW, { PROGRAM: `'${process.execPath}' '${program}'` });
  assert.deepEqual(result, { menuBar: { height: 44, sameSize: true }, panes: 1, terminals: 1, drawn: true, replayed: true, redrawn: true, linesMoveUp: true, stopsAfterThreeSpaces: 0, stopsAfterLaterSpace: 1, talkKeyStops: true }, errors);
});

test('an error lies over the terminal without moving it, and leaves', { timeout: 40000 }, async (t) => {
  const { result, errors } = await runInElectron(t, ERROR);
  assert.deepEqual(result, { message: ['The terminal request is too large or the terminal is busy.'], terminalStays: true, leaves: true }, errors);
});

async function recordOffScreen(t, { settings = {}, ear = EAR, note = 'Recording saved' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'joy-off-screen-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [app, home, menuBar] = ['app', 'home', 'menu-bar.txt'].map((name) => join(root, name));
  mkdirSync(join(app, 'bin'), { recursive: true });
  for (const name of readdirSync(APP_DIR)) if (name !== 'package.json' && name !== 'bin') symlinkSync(join(APP_DIR, name), join(app, name));
  for (const name of readdirSync(join(APP_DIR, 'bin'))) if (name !== 'joy-ear') symlinkSync(join(APP_DIR, 'bin', name), join(app, 'bin', name));
  writeFileSync(join(app, 'bin', 'joy-ear'), ear);
  chmodSync(join(app, 'bin', 'joy-ear'), 0o755);
  writeFileSync(join(app, 'off-screen.cjs'), OFF_SCREEN);
  writeFileSync(join(app, 'package.json'), '{"name":"joy","main":"off-screen.cjs"}');
  mkdirSync(join(home, '.joy'), { recursive: true, mode: 0o700 });
  const store = new SettingsStore(join(home, '.joy', 'joy.db'));
  store.update(settings);
  store.close();

  const run = spawn(electron, [app], { env: { ...process.env, HOME: home, JOY_HOME: join(home, '.joy'), MENU_BAR: menuBar }, stdio: 'ignore' });
  const closed = new Promise((resolve) => { run.once('close', resolve); });
  const shown = () => { try { return readFileSync(menuBar, 'utf8').trim().split('\n'); } catch { return []; } };
  async function until(count) { for (let i = 0; i < 200 && shown().length < count; i += 1) await new Promise((resolve) => { setTimeout(resolve, 50); }); }
  await until(1);
  const started = performance.now();
  await until(2);
  const seconds = (performance.now() - started) / 1000;
  run.kill('SIGTERM');
  await closed;
  assert.deepEqual(shown(), ['● Recording', note]);
  return { home, seconds };
}

function savedRecording(dir) {
  const files = readdirSync(dir);
  assert.equal(files.length, 1);
  assert.match(files[0], /^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.txt$/);
  return readFileSync(join(dir, files[0]), 'utf8');
}

test('⌃⌥Space off screen records to the Desktop or the chosen folder, and doing it again saves it', { timeout: 40000 }, async (t) => {
  const recordingsFolder = mkdtempSync(join(tmpdir(), 'joy-chosen-'));
  t.after(() => rmSync(recordingsFolder, { recursive: true, force: true }));
  const [{ home }, , unheard] = await Promise.all([recordOffScreen(t), recordOffScreen(t, { settings: { recordingsFolder } }), recordOffScreen(t, { ear: SLOW_EAR, note: 'Nothing recorded' })]);
  const said = 'The first phrase. The second phrase.\n';
  assert.equal(savedRecording(join(home, 'Desktop', 'Joy Recordings')), said);
  assert.equal(savedRecording(recordingsFolder), said);
  assert.ok(unheard.seconds < 2, `stopping before the microphone was ready took ${unheard.seconds} s`);
});
