import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import installedElectron from 'electron';
import { SettingsStore } from '../core/settings.ts';
import { APP_DIR, buildApp, buildServices } from '../scripts/build.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));

// A copy of Electron that runs in the background, so the tests put no icon in the Dock.
const background = mkdtempSync(join(tmpdir(), 'joy-electron-'));
after(() => rmSync(background, { recursive: true, force: true }));
execFileSync('/bin/cp', ['-cR', join(installedElectron, '../../..'), background]);
execFileSync('/usr/bin/plutil', ['-replace', 'LSUIElement', '-bool', 'true', join(background, 'Electron.app/Contents/Info.plist')]);
const electron = join(background, 'Electron.app/Contents/MacOS/Electron');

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

// Two chats side by side each open a preview. One is answered twice, and the other chat ends.
const PREVIEWS = `
scenario(async () => {
  const { services, webContents } = await openWindow();
  const { page, texts, click, heard } = driver(webContents);
  await until(async () => (await terminals()).length === 1 && (await texts('.term-pane')).length === 1);
  const [left] = await terminals();
  await page("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true }))");
  await until(async () => (await texts('.term-pane')).length === 2);
  // Each scrollbar stands in the middle of the strip beside its text, and the divider leaves it free.
  result.scrollbars = await page("[...document.querySelectorAll('.term-pane')].map((pane) => { const box = (selector) => pane.querySelector(selector).getBoundingClientRect(); const slider = box('.scrollbar.vertical > .slider'); const before = slider.left - box('.xterm-screen').right; const after = pane.getBoundingClientRect().right - slider.right; const divider = document.querySelector('.term-split-divider').getBoundingClientRect(); return slider.width === 4 && before >= 0 && Math.abs(before - after) < 0.1 && (divider.left > slider.right - 1 || divider.right < slider.left); })");
  // A pane's handle shows only while the mouse is near it, or on the line between the panes.
  result.handles = [];
  for (const spot of ["pane.left + 40, pane.top + 200", "pane.left + pane.width / 2 + 60, pane.top + 30", "line.left + 3, line.top + 200"]) {
    await page("(() => { const pane = document.querySelector('.term-pane').getBoundingClientRect(); const line = document.querySelector('.term-split-divider').getBoundingClientRect(); const [clientX, clientY] = [" + spot + "]; document.elementFromPoint(clientX, clientY).dispatchEvent(new PointerEvent('pointermove', { clientX, clientY, bubbles: true })); })()");
    const wanted = [[0, 0], [1, 0], [1, 1]][result.handles.length].join();
    const shown = () => page("[...document.querySelectorAll('.term-pane-handle')].map((handle) => Number(getComputedStyle(handle).opacity)).join()");
    await until(async () => await shown() === wanted);
    result.handles.push(await shown());
  }
  // Dragged by its handle, a small pane changes places with a big one once it is deep enough in it. It grows halfway, the other one shrinks fully, and their text fits.
  const nudge = (key) => page("document.querySelector('.term-split-divider').dispatchEvent(new KeyboardEvent('keydown', { key: '" + key + "', bubbles: true }))");
  for (let i = 0; i < 3; i += 1) { await nudge('ArrowLeft'); await wait(50); }
  const widths = () => page("(() => { const wide = (element) => element.getBoundingClientRect().width; const area = wide(document.querySelector('.term-panes')); return [...document.querySelectorAll('.term-pane')].map((pane) => [Math.round(wide(pane) / area * 100), Math.round(wide(pane.querySelector('.term-host')) - wide(pane))].join()); })()");
  const places = () => page("[...document.querySelectorAll('.term-pane')].map((pane) => Math.round(pane.getBoundingClientRect().left))");
  const point = (type, share) => page("(() => { const area = document.querySelector('.term-panes').getBoundingClientRect(); const handle = document.querySelector('.term-pane-handle'); handle.setPointerCapture = () => {}; handle.dispatchEvent(new PointerEvent('" + type + "', { pointerId: 1, button: 0, bubbles: true, clientX: area.left + area.width * " + share + ", clientY: area.top + 14 })); })()");
  const apart = await places();
  await page("window.fits = -1; new ResizeObserver(() => { window.fits += 1; }).observe(document.querySelector('.term-host')); 0");
  await point('pointerdown', 0.175);
  await point('pointermove', 0.5);
  await wait(100);
  result.fitting = [await widths()];
  await point('pointermove', 0.6);
  await until(async () => JSON.stringify(await places()) === JSON.stringify([...apart].reverse()));
  result.glide = [await page("window.fits"), await page("getComputedStyle(document.querySelector('.term-landing')).visibility")];
  result.fitting.push(await widths());
  await point('pointerup', 0.6);
  await until(async () => !(await texts('[data-pane-moving]')).length);
  result.glide.push(JSON.stringify(await places()) === JSON.stringify([...apart].reverse()), await page("getComputedStyle(document.querySelector('.term-landing')).opacity !== '1'"));
  result.fitting.push(await widths());
  // Let go over its own place, it goes back.
  await point('pointerdown', 0.675);
  await point('pointermove', 0.6);
  await point('pointerup', 0.6);
  await until(async () => !(await texts('[data-pane-moving]')).length);
  result.glide.push(JSON.stringify(await places()) === JSON.stringify([...apart].reverse()));
  await point('pointerdown', 0.675);
  await point('pointermove', 0.1);
  await wait(100);
  await until(async () => (await widths())[0] === '35,10');
  await point('pointerup', 0.1);
  await until(async () => !(await texts('[data-pane-moving]')).length && JSON.stringify(await places()) === JSON.stringify(apart));
  for (let i = 0; i < 3; i += 1) { await nudge('ArrowRight'); await wait(50); }
  await page("document.querySelectorAll('.term-pane')[1].querySelector('textarea').focus()");
  const right = (await terminals()).find((id) => id !== left);
  const start = (id, name) => terminals({ op: 'write', id, data: process.env.CHAT + ' ' + name + '\\r' });

  await start(left, 'left');
  await until(async () => (await texts('.visual-preview h2')).length);
  result.asked = await texts('.visual-preview h2');
  await start(right, 'right');
  await until(async () => (await texts('.preview-control-count'))[0] === '1');
  await click('.visual-preview .preview-close');
  // Closing one goes back to the list it was opened from. Answering it goes back to the terminals.
  const listShows = () => page("(() => { const list = document.querySelector('.preview-history'); return Boolean(list) && getComputedStyle(list).visibility; })()");
  await until(async () => !(await texts('.visual-preview')).length);
  result.list = [await listShows()];
  webContents.debugger.attach();
  // A real press, which could take the focus from the terminal.
  const openList = async () => {
    const [x, y] = await page("(() => { const { left, top, width, height } = document.querySelector('.preview-control').getBoundingClientRect(); return [left + width / 2, top + height / 2]; })()");
    for (const type of ['mousePressed', 'mouseReleased']) await webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await until(async () => (await texts('.preview-card')).length === 2);
  };
  await openList();
  result.panes = await page("[...document.querySelectorAll('.preview-groups > section')].map((e) => [e.querySelector('h3 > b').textContent, e.querySelector('.preview-card-name').textContent, e.querySelector('.preview-card-status').textContent])");

  const answer = async (choice, words) => {
    await click('.preview-groups > section:last-child .preview-card');
    await click('.visual-preview-option:nth-child(' + choice + ') input');
    result.list.push(await listShows());
    await page("document.querySelector('.visual-preview [contenteditable]').focus()");
    if (words) await webContents.insertText(words);
    await click('.visual-preview .send:not(:disabled)');
    await until(async () => !(await texts('.visual-preview')).length);
    result.list.push(await listShows());
    result.typesOn.push(await page("Boolean(document.activeElement.closest('.term-pane'))"));
    await openList();
  };
  result.typesOn = [];
  await answer(1);
  await until(async () => heard('left').length === 1);
  result.ticked = await page("document.querySelectorAll('.visual-preview input:checked').length");
  await answer(2, 'Make it bigger.');
  await until(async () => heard('left').length === 2);
  result.heard = [heard('left').map((line) => line.replace(/preview [0-9a-f]{8}/, 'preview ID')), heard('right').filter(Boolean)];

  await click('.preview-groups > section:last-child .preview-card');
  result.answered = [await until(async () => { const past = await texts('.past-answers p'); return past.length && past; }), await texts('.visual-preview-option:has(.visual-preview-picked) .visual-preview-choice-name')];
  result.blank = await page("!document.querySelector('.visual-preview input:checked') && !document.querySelector('.visual-preview [contenteditable]').textContent");
  // A picture dragged over the window lights up the answer box, and nothing else.
  const drag = (type) => page("(() => { const dataTransfer = new DataTransfer(); dataTransfer.items.add(new File(['x'], 'one.png', { type: 'image/png' })); document.querySelector('.visual-preview-stage').dispatchEvent(new DragEvent('" + type + "', { dataTransfer, bubbles: true, cancelable: true })); })()");
  await drag('dragenter');
  await until(async () => (await texts('.composer-landing')).length === 1);
  result.dropping = [await texts('.composer-placeholder'), await page("(async () => { await new Promise((done) => setTimeout(done, 300)); return ['header', '.visual-preview-choices', 'footer'].map((part) => getComputedStyle(document.querySelector('.preview-panel > ' + part)).opacity); })()")];
  await drag('drop');
  await until(async () => (await texts('.composer-images li')).length === 1);
  result.dropping.push((await texts('.composer-landing')).length);
  await click('.composer-images button');
  await until(async () => !(await texts('.composer-images li')).length);
  // Taking a picture away gives the cursor back to the answer.
  await page("(() => { const clipboardData = new DataTransfer(); clipboardData.items.add(new File(['x'], 'one.png', { type: 'image/png' })); document.querySelector('.composer-field').dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })); })()");
  await until(async () => (await texts('.composer-images li')).length === 1);
  await page("document.querySelector('.composer-images button').focus()");
  await click('.composer-images button');
  await until(async () => !(await texts('.composer-images li')).length);
  await webContents.insertText('Still here');
  result.typesAfterPicture = await page("document.querySelector('.composer-field').textContent");
  await click('.visual-preview .preview-close');
  await until(async () => !(await texts('.visual-preview')).length);
  result.list.push(await listShows());

  const size = () => page("(() => { const { width, height } = document.querySelector('.preview-history').getBoundingClientRect(); return [width / innerWidth, height / innerHeight].map((share) => Math.round(share * 100)); })()");
  await terminals({ op: 'close', id: right });
  await until(async () => (await texts('.preview-groups > section')).length === 1);
  result.left = await texts('.preview-card-name');
  await terminals({ op: 'close', id: left });
  await until(async () => (await texts('.preview-history p'))[0]?.startsWith('No previews yet'));
  result.emptyIsSmall = (await size()).every((share) => share < 25);
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

// A chat shows its plan beside its terminal. It is commented on, revised, commented on again and approved.
const PLAN = `
scenario(async () => {
  const { services, webContents } = await openWindow();
  const { page, texts, click, heard } = driver(webContents);
  const message = async (count) => { await until(async () => heard('plan').length === count); return heard('plan')[count - 1].replace(/preview [0-9a-f]{8}/, 'preview ID'); };
  const write = async (field, words) => {
    await until(() => page("document.querySelector('" + field + " [contenteditable]')?.isContentEditable"));
    await page("document.querySelector('" + field + " [contenteditable]').focus()");
    await webContents.insertText(words);
  };
  const submit = () => click('.plan .plan-actions > .primary:not(:disabled)');
  await until(async () => (await terminals()).length === 1 && (await texts('.term-pane')).length === 1);
  const [id] = await terminals();
  await terminals({ op: 'write', id, data: process.env.CHAT + ' plan\\r' });
  await until(async () => (await texts('.plan [data-line]')).length === 4);
  const side = () => page("(() => { const [plan, panes, rail] = ['.plan', '.term-panes', '.sidebar'].map((s) => document.querySelector(s).getBoundingClientRect()); return [Math.abs(plan.left - panes.right) < 1, Math.abs(plan.right - rail.left) < 1]; })()");
  await until(async () => (await side()).every(Boolean));
  result.beside = await texts('.plan > header > :is(h2, small)');
  // The header and the buttons are what the pointer finds there, not the terminals behind them.
  result.onTop = await page("['.plan h2', '.plan .preview-close', '.plan-actions > .primary'].every((s) => { const { left, top, width, height } = document.querySelector(s).getBoundingClientRect(); return document.elementFromPoint(left + width / 2, top + height / 2)?.closest('.plan'); })");
  result.keepsFocus = await page("Boolean(document.activeElement.closest('.term-pane'))");
  result.lines = await texts('.plan [data-line]');

  await page("(() => { const words = document.querySelector('[data-line=\\"1\\"]').firstChild; document.getSelection().setBaseAndExtent(words, 7, words, 19); })()");
  await click('.plan-select');
  await write('.comment-card', 'Make it 30.');
  webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  await until(async () => !(await texts('.comment-card')).length);
  result.backToNote = await page("document.activeElement.matches('.plan footer .composer-field')");
  const place = (selector) => page("(() => { const { left, right, top, bottom } = document.querySelector('" + selector + "').getBoundingClientRect(); return { left, right, top, bottom }; })()");
  // A click beside the last line drops a pin there. Without words, it goes away at the next click.
  webContents.debugger.attach();
  const press = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) await webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  };
  const line = await place('[data-line="3"]');
  await press(line.left + 200, line.top + 9);
  await until(async () => (await texts('.comment-pin')).length === 2);
  await wait(400);
  const dropped = await place('.comment-pin:nth-child(2)');
  result.dropsAtClick = Math.hypot(dropped.left - line.left - 200, dropped.bottom - line.top - 9) <= 2;
  result.linesStay = (await place('[data-line="3"]')).top === line.top;
  await press(line.left + 30, line.top + 9);
  await until(async () => { const { left } = await place('.comment-pin:nth-child(2)'); return Math.abs(left - line.left - 30) <= 2; });
  result.oneOpen = [(await texts('.comment-pin')).length, (await texts('.comment-card')).length];
  await write('.comment-card', 'By when?');
  // The close button keeps the words. It is what the pointer finds at the corner of the box.
  const close = await place('.comment-pin-card > .preview-close');
  await press((close.left + close.right) / 2, (close.top + close.bottom) / 2);
  await until(async () => !(await texts('.comment-card')).length);
  await wait(400);
  // Saved, it waits after the words of its line.
  const end = await page("(() => { const words = document.createRange(); words.selectNodeContents(document.querySelector('[data-line=\\"3\\"]')); return words.getBoundingClientRect().right; })()");
  result.waitsAfterWords = Math.abs((await place('.comment-pin:nth-child(2)')).left - end - 8) <= 1;
  result.marked = await page("[...CSS.highlights.get('plan-comment')].map(String)");
  await write('.plan > footer', 'Keep it short.');
  result.waiting = await texts('.plan output');
  await submit();
  result.first = await message(1);

  await until(async () => (await texts('.plan header small'))[0] === 'Version 2');
  result.changed = await until(async () => { const changed = await texts('.plan-line[data-changed] [data-line]'); return changed.length && changed; });
  await wait(400);
  const [moved, changedLine] = [await place('.comment-pin'), await place('[data-line="1"]')];
  result.stays = moved.bottom > changedLine.top && moved.bottom <= changedLine.bottom;
  await click('.comment-pin');
  await click('.comment-text');
  await write('.comment-card', ' Or 40.');
  await submit();
  result.second = await message(2);
  // Submitting closes it. It opens again from the previews, with what was written.
  await until(async () => !(await texts('.plan')).length);
  await click('.preview-control');
  await until(async () => (await texts('.preview-card')).length === 1);
  await click('.preview-card');
  result.listMakesRoom = await until(async () => !(await texts('.preview-history')).length);
  result.kept = await until(async () => { const kept = await page("[...document.querySelectorAll('.plan .comment-pin')].map((pin) => pin.title)"); return kept.length && kept; });
  await click('.plan .preview-close');
  result.closesToList = await until(async () => (await texts('.preview-card')).length === 1);
  await click('.preview-card');
  await click('.plan-actions > button:not(.primary):not(:disabled)');
  result.approved = await message(3);
  await until(async () => !(await texts('.plan')).length);
  result.answersToTerminals = !(await texts('.preview-history')).length;
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

// The picture of an update is drawn in Settings, and again where it grows over the window.
const UPDATE = `
scenario(async () => {
  let state = { version: '0.0.1', asked: true, status: 'downloading', next: '0.0.2', percent: 60, size: 1e8 };
  let installed = false;
  ipcMain.handle('update-state', () => state);
  ipcMain.on('update-install', () => { installed = true; });
  const { services, webContents } = await openWindow();
  const { page } = driver(webContents);
  await until(async () => (await terminals()).length === 1);
  await wait(500);
  const drawn = (selector) => until(() => page("(() => { const c = document.querySelector('" + selector + "'); if (!c?.clientWidth) return false; const shown = c.width && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean); return [Boolean(shown), c.width / c.clientWidth / devicePixelRatio >= 1]; })()"));
  webContents.send('update-open');
  result.settings = await drawn('.update-emblem');
  state = { ...state, status: 'ready', percent: 100 };
  webContents.send('update-state', state);
  result.growing = await drawn('.update-finish-emblem');
  result.restarts = await until(async () => installed);
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

// Comments are pinned on a page and on a picture, sent, found again and changed.
const PINS = `
scenario(async () => {
  const { services, webContents } = await openWindow();
  const { page, texts, click, heard } = driver(webContents);
  const box = (selector) => page("(() => { const { left, top, width, height } = document.querySelector('" + selector + "').getBoundingClientRect(); return { left, top, width, height }; })()");
  // Unlike sendInputEvent, this also reaches a sandboxed page.
  const mouse = (event) => webContents.debugger.sendCommand('Input.dispatchMouseEvent', event);
  const press = async (selector, x, y, modifiers = 0) => {
    const { left, top, width, height } = await box(selector);
    const at = { x: Math.round(left + (x < 1 ? x * width : x)), y: Math.round(top + (y < 1 ? y * height : y)), button: 'left', clickCount: 1, modifiers };
    await mouse({ type: 'mousePressed', ...at });
    await mouse({ type: 'mouseReleased', ...at });
  };
  const say = async (words) => {
    await until(() => page("Boolean(document.querySelector('.comment-pin-card:not([data-waiting])')) && document.activeElement.matches('.comment-pin-card [contenteditable]')"));
    await webContents.insertText(words);
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    await until(async () => !(await texts('.comment-pin-card')).length);
  };
  const pins = () => texts('.comment-pin');
  const ALT = 1;
  webContents.debugger.attach();
  const message = async (count) => { await until(async () => heard('pins').length === count); return heard('pins')[count - 1].replace(/preview [0-9a-f]{8}/, 'preview ID'); };
  const submit = async () => { await click('.visual-preview .send:not(:disabled)'); await until(async () => !(await texts('.visual-preview')).length); };
  await until(async () => (await terminals()).length === 1 && (await texts('.term-pane')).length === 1);
  const [id] = await terminals();
  await terminals({ op: 'write', id, data: process.env.CHAT + ' pins\\r' });
  await until(() => page("Boolean(document.querySelector('.visual-preview-frame'))"));
  await wait(500);
  result.title = await texts('.visual-preview h2');

  await press('.visual-preview-frame', 60, 110);
  await say('Is there a smaller one?');
  await press('.visual-preview-frame', 200, 160);
  await until(() => page("Boolean(document.querySelector('.comment-pin-card:not([data-waiting])'))"));
  await press('.comment-pin-card > .preview-close', 0.5, 0.5);
  result.closesEmpty = await until(async () => !(await texts('.comment-pin-card')).length) && (await pins()).length === 1;
  await press('.visual-preview-frame', 60, 220);
  await wait(200);
  result.buttonStillWorks = (await pins()).length === 1;
  await press('.visual-preview-frame', 60, 220, ALT);
  await say('Make this bigger');
  const pin = await box('.comment-pin');
  const frame = await box('.visual-preview-frame');
  result.pinIsWhereTheClickWas = Math.hypot(pin.left - frame.left - 60, pin.top + pin.height - frame.top - 110) <= 2;
  await mouse({ type: 'mouseWheel', x: Math.round(frame.left + 300), y: Math.round(frame.top + 300), deltaX: 0, deltaY: 50 });
  result.pinsScroll = await until(async () => Math.round(pin.top - (await box('.comment-pin')).top) === 50);
  await mouse({ type: 'mouseWheel', x: Math.round(frame.left + 300), y: Math.round(frame.top + 300), deltaX: 0, deltaY: 100 });
  result.hiddenOutOfView = await until(async () => (await pins()).join() === 'Comment 2');
  await click('.visual-preview-option:nth-child(2) .visual-preview-choice');
  await until(() => page("Boolean(document.querySelector('.visual-preview-image')?.complete)"));
  await press('.visual-preview-image', 0.25, 0.5);
  await say('Too dark');
  result.waiting = [await texts('.visual-preview-selection'), await texts('.visual-preview-badges')];
  // The cursor is back in the answer, so Enter sends everything.
  result.backToAnswer = await page("document.activeElement.matches('.visual-preview footer .composer-field')");
  webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  await until(async () => !(await texts('.visual-preview')).length);
  const [words, ...pictures] = (await message(1)).split(' Attached image: ');
  result.first = words;
  result.pictures = pictures.map((path) => readFileSync(path).subarray(0, 3).toString('hex'));

  await click('.preview-control');
  await click('.preview-card');
  await until(async () => (await pins()).length === 1);
  result.found = [await texts('.visual-preview-selection'), await texts('.past-answers p')];
  await click('.comment-pin');
  result.sent = await texts('.comment-pin-card small');
  await click('.comment-pin-card .comment-text');
  await say(' here');
  await click('.preview-nav.previous');
  await until(async () => (await pins()).length === 2);
  // A file dragged straight onto the page lights up the answer box, until the mouse moves without it.
  const drag = (type) => webContents.debugger.sendCommand('Input.dispatchDragEvent', { type, x: 600, y: 200, data: { items: [], files: ['/tmp/one.png'], dragOperationsMask: 1 } });
  await drag('dragEnter');
  await drag('dragOver');
  await until(async () => (await texts('.composer-landing')).length === 1);
  await drag('dragCancel');
  await mouse({ type: 'mouseMoved', x: 600, y: 75 });
  await until(async () => !(await texts('.composer-landing')).length);
  await submit();
  result.second = (await message(2)).split(' Attached image: ')[0];
  services.stop({ keepTerminals: false });
  await wait(300);
});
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
    page: 'the page', outside: [404, 404], hello: 'hello', afterCoreRestart: 'hello',
    keptAfterCoreRestart: ['kept'], keptAfterWindowRestart: ['kept'], adopted: ['kept'], daemonAfterQuit: 'stopped',
  });
});

test('the built window paints the numbers for the menu bar, a full-screen program is whole again after a reload, dictation survives a third space, and ⌃⌥Space starts and stops it', { timeout: 40000 }, async (t) => {
  await buildApp();
  const program = join(mkdtempSync(join(tmpdir(), 'joy-program-')), 'program.mjs');
  t.after(() => rmSync(dirname(program), { recursive: true, force: true }));
  writeFileSync(program, FULL_SCREEN_PROGRAM);
  const { result, errors } = await runInElectron(t, WINDOW, { PROGRAM: `'${process.execPath}' '${program}'` });
  assert.deepEqual(result, { menuBar: { height: 44, sameSize: true }, panes: 1, terminals: 1, drawn: true, replayed: true, redrawn: true, linesMoveUp: true, stopsAfterThreeSpaces: 0, stopsAfterLaterSpace: 1, talkKeyStops: true }, errors);
});

function chatFolder(t) {
  const folder = mkdtempSync('/tmp/joy-chats-');
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'sessions'));
  symlinkSync(process.execPath, join(folder, 'claude'));
  writeFileSync(join(folder, 'chat.mjs'), CHAT);
  return { folder, env: { CLAUDE_CONFIG_DIR: folder, PICTURES: folder, CHAT: `${folder}/claude ${folder}/chat.mjs` } };
}

test('an error lies over the terminal without moving it, and leaves', { timeout: 40000 }, async (t) => {
  await buildApp();
  const { result, errors } = await runInElectron(t, ERROR);
  assert.deepEqual(result, { message: ['The terminal request is too large or the terminal is busy.'], terminalStays: true, leaves: true }, errors);
});

test('previews from two panes stay with their chats, and every answer reaches the chat that asked', { timeout: 40000 }, async (t) => {
  await buildApp();
  const { folder, env } = chatFolder(t);
  for (const name of ['left-1', 'left-2', 'right-1', 'right-2']) writeFileSync(join(folder, `${name}.svg`), '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9" />');
  const { result, errors } = await runInElectron(t, PREVIEWS, env);
  assert.deepEqual(result, {
    asked: ['Preview from Pane 1 · ~'],
    panes: [['This pane', 'right-1.svg and 1 more', 'New'], ['Pane 1', 'left-1.svg and 1 more', 'Seen']], ticked: 0,
    heard: [['My answer to your Joy preview ID: I picked 1. left-1.svg.', 'My new answer to your Joy preview ID, instead of my last one: I picked 2. left-2.svg. Make it bigger.'], []],
    answered: [['Picked 2. left-2.svg · “Make it bigger.”', 'Picked 1. left-1.svg'], ['left-2.svg']], blank: true, typesAfterPicture: 'Still here', scrollbars: [true, true], glide: [1, 'visible', true, true, true], fitting: [['35,10', '65,10'], ['50,10', '35,10'], ['65,10', '35,10']], handles: ['0,0', '1,0', '1,1'], dropping: [['Drop your picture here'], ['0.35', '0.35', '1'], 0],
    list: [false, 'hidden', false, 'hidden', false, 'visible'], typesOn: [true, true],
    left: ['left-1.svg and 1 more'],
    emptyIsSmall: true,
  }, errors);
});

test('a plan opens beside its chat, takes comments, shows the next version in place and is approved', { timeout: 40000 }, async (t) => {
  await buildApp();
  const { folder, env } = chatFolder(t);
  writeFileSync(join(folder, 'plan.md'), '# Second listener\n\n1. Record 20 sentences\n2. Try **three** listeners\n\nThen pick the best one.\n');
  const { result, errors } = await runInElectron(t, PLAN, env);
  assert.deepEqual(result, {
    beside: ['Plan from this chat · ~'], onTop: true, keepsFocus: true,
    lines: ['Second listener', 'Record 20 sentences', 'Try three listeners', 'Then pick the best one.'],
    dropsAtClick: true, linesStay: true, oneOpen: [2, 1], backToNote: true, waitsAfterWords: true,
    marked: ['20 sentences'], waiting: ['3 comments to submit'],
    first: 'My comments on your plan (Joy preview ID): On “20 sentences”: Make it 30. On “Then pick the best one.”: By when? Keep it short.',
    changed: ['Record 30 sentences'], stays: true,
    second: 'My comments on your plan (Joy preview ID): On “Record 30 sentences”, instead of “Make it 30.”: Make it 30. Or 40.',
    kept: ['Make it 30. Or 40.', 'By when?'], listMakesRoom: true, closesToList: true, answersToTerminals: true,
    approved: 'I approve your plan (Joy preview ID). Go ahead.',
  }, errors);
});

test('the picture of an update is drawn in Settings and while it grows over the window', { timeout: 40000 }, async (t) => {
  await buildApp();
  const { result, errors } = await runInElectron(t, UPDATE);
  assert.deepEqual(result, { settings: [true, true], growing: [true, true], restarts: true }, errors);
});

test('comments pinned on a preview reach the chat with their place and a picture, and can be changed later', { timeout: 40000 }, async (t) => {
  await buildApp();
  const { folder, env } = chatFolder(t);
  writeFileSync(join(folder, 'page.html'), '<!doctype html><style>body > * { position: absolute; left: 20px; margin: 0; width: 200px; height: 40px }</style>'
    + '<p style="top: 100px">Qwen is the listener</p><button style="top: 200px" onclick="this.textContent = \'Pressed\'">Press</button><p style="top: 3000px">The end</p>');
  writeFileSync(join(folder, 'picture.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="teal"/></svg>');
  const { result, errors } = await runInElectron(t, PINS, env);
  assert.deepEqual(result, {
    title: ['Preview from this chat · ~'], closesEmpty: true, backToAnswer: true, buttonStillWorks: true, pinIsWhereTheClickWas: true, pinsScroll: true, hiddenOutOfView: true,
    waiting: [['3 comments to send'], ['2 comments', '1 comment']],
    first: 'My answer to your Joy preview ID: On page.html, 1 at “Qwen is the listener”: Is there a smaller one? 2 at “Pressed”: Make this bigger. '
      + 'On picture.svg, 1 at 25% across and 50% down: Too dark.',
    pictures: ['ffd8ff', 'ffd8ff'],
    found: [['✓ Sent to Claude'], ['3 comments · 2 pictures']], sent: ['Sent'],
    second: 'More on your Joy preview ID. My earlier comments still stand: On picture.svg, 1 at 25% across and 50% down, instead of “Too dark”: Too dark here.',
  }, errors);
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
  await buildApp();
  const recordingsFolder = mkdtempSync(join(tmpdir(), 'joy-chosen-'));
  t.after(() => rmSync(recordingsFolder, { recursive: true, force: true }));
  const [{ home }, , unheard] = await Promise.all([recordOffScreen(t), recordOffScreen(t, { settings: { recordingsFolder } }), recordOffScreen(t, { ear: SLOW_EAR, note: 'Nothing recorded' })]);
  const said = 'The first phrase. The second phrase.\n';
  assert.equal(savedRecording(join(home, 'Desktop', 'Joy Recordings')), said);
  assert.equal(savedRecording(recordingsFolder), said);
  assert.ok(unheard.seconds < 2, `stopping before the microphone was ready took ${unheard.seconds} s`);
});
