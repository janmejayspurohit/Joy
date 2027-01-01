import { app, BrowserWindow, dialog, globalShortcut, Menu, nativeImage, shell, ipcMain, powerMonitor, session, Tray, type MessageBoxOptions } from 'electron';
import { Console } from 'node:console';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { atLogin, setAtLogin } from './atLogin.ts';
import { Stayup } from './stayup.ts';
import { allowMicrophone, listMicrophones, microphoneAccess } from './permissions.ts';
import { WorkAwake } from './workAwake.ts';
import { ConditionsService, searchCities } from './conditions.ts';
import { takePicture } from './windowPicture.ts';
import { MenuBar, type StatsChoice } from './menuBar.ts';
import type { AtLogin, Microphones, PermissionStatus } from '../web/src/permissions.ts';
import { DEFAULT_RECORDINGS_FOLDER } from '../web/src/voice/recordings.ts';
import { AWAKE_DURATIONS, type AwakeDuration } from '../web/src/awake.ts';
import type { City } from '../core/settings.ts';
import type { UpdateState } from '../web/src/updates.ts';
import type { Conditions } from '../web/src/weather/conditions.ts';
import { CONTROL_DIR, HOME, JOY_HOME, LOG_DIR, ensureDirs } from '../core/paths.ts';
import { APP_ORIGIN, devUiOrigin, externalLink, isJoyPage, isJoySender } from './desktopPolicy.ts';
import { findFiles, openFile } from './files.ts';
import { endLeftovers } from './leftovers.ts';
import { quitActivity, terminalDaemon } from './quitActivity.ts';
import { enterFullScreen, leaveFullScreenSpace, restoreAwakeDuration, restoreWindowPlacement, saveAwakeDuration, saveWindowPlacement } from './windowPlacement.ts';
import { Recording } from './recording.ts';
import { RotatingLog } from './rotatingLog.ts';
import { Services, type CoreLink } from './services.ts';
import { isOnStudio, isOutgoingFile, sendToStudio } from './studioFiles.ts';
import { saveTerminalResume, trackTerminalResume } from './terminalResume.ts';
import { registerUiScheme, serveUi } from './uiProtocol.ts';
import { Updates } from './updates.ts';

if (process.env.JOY_DEVTOOLS === '1') {
  app.commandLine.appendSwitch('remote-debugging-port', '9333');
  app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1');
}
app.setName('Joy');
ensureDirs();
app.setPath('userData', join(JOY_HOME, 'browser'));
registerUiScheme();

const COMMAND = /^--joy-command=(restart-core|restart-window|stop)$/;
const APP_DIR = app.getAppPath();
const BIN_DIR = join(APP_DIR, 'bin');
const UI_ORIGIN = !app.isPackaged && process.env.JOY_UI_URL ? devUiOrigin(process.env.JOY_UI_URL) : APP_ORIGIN;
const PAGE_PREFERENCES = { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false };
let link: CoreLink | undefined;
let win: BrowserWindow | undefined;
let quitting = false;
let confirmingQuit = false;
let windowCloseRequested = false;
let awakeLoaded = false;
let placementLoaded = false;
let trackResume: ((visible: boolean) => void) | undefined;
const stayup = new Stayup(function publish(duration) { win?.webContents.send('awake-state', duration); });
const conditions = new ConditionsService(function publish(next) { win?.webContents.send('weather-conditions', next); });

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else if (readCommand(process.argv)) {
  console.error('Joy is not running.');
  app.exit(1);
}
globalThis.console = new Console(new RotatingLog(join(LOG_DIR, 'joy.log')));
const workAwake = new WorkAwake();
const services = new Services(APP_DIR, () => workAwake.printed());

const menuBar = new MenuBar({
  programs: BIN_DIR,
  average: (numbers) => win?.webContents.send('stats-numbers', numbers),
  open(page, bounds) {
    const window = new BrowserWindow({
      ...bounds, title: 'Joy', type: 'panel', frame: false, transparent: true, resizable: false, fullscreenable: false, show: false,
      webPreferences: { ...PAGE_PREFERENCES, additionalArguments: [`--joy-ui-origin=${UI_ORIGIN}`] },
    });
    window.setAlwaysOnTop(true, 'pop-up-menu');
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    loadPage(window, `#${page}`);
    return window;
  },
});

const updates = app.isPackaged ? new Updates({
  version: app.getVersion(), bundle: resolve(APP_DIR, '../../..'), folder: join(JOY_HOME, 'update'),
  publish: (state) => win?.webContents.send('update-state', state),
  restart: restartWindow,
}) : undefined;
// Joy 0.2.0 and 0.2.1 could save a GitHub key here, from when the releases were private.
void rm(join(JOY_HOME, 'update-key'), { force: true });

function readCommand(argv: string[]): string | undefined {
  return argv.map((arg) => COMMAND.exec(arg)?.[1]).find(Boolean);
}

function createWindow({ port, token }: CoreLink): BrowserWindow {
  const window = new BrowserWindow({
    width: 1560, height: 980, minWidth: 980, minHeight: 640,
    title: 'Joy', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 11 },
    backgroundColor: '#000000',
    show: false,
    webPreferences: {
      ...PAGE_PREFERENCES,
      additionalArguments: [`--joy-ui-origin=${UI_ORIGIN}`, `--joy-port=${port}`, `--joy-token=${token}`],
    },
  });
  win = window;
  window.on('enter-full-screen', function entered(): void { if (win === window) window.webContents.send('window-full-screen', true); });
  window.on('leave-full-screen', function left(): void { if (win === window) window.webContents.send('window-full-screen', false); });
  window.on('close', function close(event): void {
    if (quitting) return;
    event.preventDefault();
    if (windowCloseRequested) return;
    windowCloseRequested = true;
    setImmediate(function requestQuit(): void { app.quit(); });
  });
  window.webContents.on('did-finish-load', function restorePlacement(): void {
    if (quitting || win !== window || !isJoyPage(window.webContents.getURL(), UI_ORIGIN)) return;
    window.webContents.removeListener('did-finish-load', restorePlacement);
    void restoreWindowPlacement(window).then(function open(fullScreen): void {
      if (quitting || win !== window || window.isDestroyed()) return;
      placementLoaded = true;
      // Asked before it shows, the window gets its own Space at once. Shown first, it would pull macOS to the desktop.
      if (fullScreen) enterFullScreen(window);
      window.show();
    });
    void restoreAwakeDuration(window).then(function restoreAwake(duration): void {
      if (quitting || win !== window || window.isDestroyed() || awakeLoaded) return;
      awakeLoaded = true;
      stayup.set(duration);
    });
  });
  loadPage(window);
  trackResume = trackTerminalResume(window);
  // Holding ⌘W to close the last terminal would otherwise repeat and quit Joy.
  window.webContents.on('before-input-event', function ignoreHeldClose(event, input): void {
    if (input.type === 'keyDown' && input.isAutoRepeat && input.meta && input.key.toLowerCase() === 'w') event.preventDefault();
  });
  window.webContents.on('render-process-gone', function rendererGone(_event, details) {
    console.warn('Joy renderer exited:', details.reason, details.exitCode);
    if (!quitting && details.reason !== 'clean-exit') window.webContents.reload();
  });
  window.webContents.on('context-menu', function imageMenu(_event, params) {
    if (params.mediaType !== 'image' || !params.hasImageContents) return;
    Menu.buildFromTemplate([{ label: 'Copy Image', click: function copy(): void { if (win === window) window.webContents.copyImageAt(params.x, params.y); } }]).popup();
  });
  window.once('closed', function gone(): void {
    if (win !== window) return;
    win = undefined;
    placementLoaded = false;
    if (!quitting) stopEar(ear?.id);
  });
  return window;
}

function loadPage(window: BrowserWindow, page = ''): void {
  const contents = window.webContents;
  contents.on('will-frame-navigate', function navigate(event): void {
    if (!event.isMainFrame || !isJoyPage(event.url, UI_ORIGIN)) event.preventDefault();
  });
  contents.on('will-redirect', function redirect(event): void {
    if (!event.isMainFrame || !isJoyPage(event.url, UI_ORIGIN)) event.preventDefault();
  });
  contents.setWindowOpenHandler(function open({ url }): Electron.WindowOpenHandlerResponse {
    const link = externalLink(url);
    if (link && isJoyPage(contents.getURL(), UI_ORIGIN)) {
      void shell.openExternal(link).catch(function failed(): void { console.warn('Joy could not open the external link.'); });
    }
    return { action: 'deny' };
  });
  let retryDelay = 100;
  function load(): void {
    if (window.isDestroyed() || quitting) return;
    void window.loadURL(`${UI_ORIGIN}/${page}`).catch(function retry(): void {
      const delay = retryDelay;
      retryDelay = Math.min(retryDelay * 2, 1000);
      setTimeout(load, delay);
    });
  }
  load();
}

function fromWindow(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  return !!win && !win.isDestroyed() && isJoySender(event, win.webContents, UI_ORIGIN);
}

function showMain(): void {
  if (quitting || windowCloseRequested || !link) return;
  if (!win || win.isDestroyed()) win = createWindow(link);
  // The window shows itself once its page has loaded.
  if (!placementLoaded) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

type EarLineSink = (line: Record<string, unknown>) => void;
type EarSession = { id: string; send: EarLineSink; process: ChildProcess; listening: boolean; stopping: boolean; finished: boolean; failed: boolean; deadline?: ReturnType<typeof setTimeout> };

let ear: EarSession | undefined;
let microphoneId: string | null = null;
const EAR = join(BIN_DIR, 'joy-ear');
const EAR_STOP_MS = 3000;
const MAX_EAR_LINE = 256 * 1024;
// Works in every app, and needs no permission.
const TALK_KEY = 'Control+Alt+Space';
let talkKeyReady = false;
function onTalkKey(): void {
  if (recording) stopEar(recording.id);
  else if (!quitting) win?.webContents.send('ear-talk');
}

function earSend(id: string, line: Record<string, unknown>): void {
  win?.webContents.send('ear', { ...line, id });
}

function isDictationId(id: unknown): id is string {
  return typeof id === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id);
}

function readEarLine(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line);
    if (!value || typeof value !== 'object' || !('type' in value)) return undefined;
    const { type } = value;
    if (type === 'waveform' && 'levels' in value && Array.isArray(value.levels) && value.levels.length === 12 &&
        value.levels.every((level: unknown) => typeof level === 'number' && Number.isFinite(level) && level >= 0 && level <= 1)) {
      return { type, levels: value.levels };
    }
    if (!('text' in value) || typeof value.text !== 'string' || !('final' in value) || typeof value.final !== 'boolean') return undefined;
    if (type === 'text' || type === 'error' || (type === 'status' && ['downloading speech model', 'listening', 'stopped'].includes(value.text))) {
      return { type, text: value.text, final: value.final };
    }
    return undefined;
  } catch { return undefined; }
}

function earFailed(session: EarSession, text: string): void {
  if (ear !== session || session.failed) return;
  session.failed = true;
  session.send({ type: 'error', text, final: false });
}

ipcMain.on('ear-start', function onEarStart(event, id: unknown): void {
  if (quitting || !fromWindow(event) || !isDictationId(id)) return;
  if (ear) {
    stopEar(recording?.id);
    earSend(id, { type: 'error', text: recording ? 'Joy is saving your recording. Try again in a moment.' : 'The microphone is still finishing.', final: false });
    earSend(id, { type: 'status', text: 'exited', final: false });
    return;
  }
  startEar(id, (line) => earSend(id, line));
});

function startEar(id: string, send: EarLineSink): void {
  const p = spawn(EAR, microphoneId ? ['--microphone', microphoneId] : [], { stdio: ['ignore', 'pipe', 'ignore'] });
  const session: EarSession = { id, send, process: p, listening: false, stopping: false, finished: false, failed: false };
  ear = session;
  let buf = '';
  p.stdout?.setEncoding('utf8');
  p.stdout?.on('data', function data(d: string) {
    if (ear !== session || session.failed) return;
    buf += d;
    let from = 0;
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n', from)) {
      const line = i - from <= MAX_EAR_LINE ? readEarLine(buf.slice(from, i)) : undefined;
      if (!line) {
        earFailed(session, 'The microphone sent an invalid response. What you said was kept.');
        p.kill('SIGKILL');
        return;
      }
      from = i + 1;
      if (line.type === 'error') {
        earFailed(session, String(line.text));
        p.kill('SIGKILL');
        return;
      }
      if (line.type === 'status' && line.text === 'listening') session.listening = true;
      if (line.type === 'status' && line.text === 'stopped') session.finished = true;
      send(line);
    }
    buf = buf.slice(from);
    if (buf.length > MAX_EAR_LINE) {
      earFailed(session, 'The microphone sent an invalid response. What you said was kept.');
      p.kill('SIGKILL');
    }
  });
  p.on('error', function failed() { earFailed(session, 'Joy could not run the microphone helper.'); });
  p.on('close', function closed(code) {
    clearTimeout(session.deadline);
    if (ear !== session) return;
    const complete = !session.listening || (code === 0 && session.finished && !buf.length);
    if (!session.stopping || !complete) earFailed(session, 'The microphone stopped before finishing. What you said was kept.');
    ear = undefined;
    send({ type: 'status', text: 'exited', final: false });
  });
}

function stopEar(id: string | undefined, immediate = false): void {
  const session = ear;
  if (!session || session.id !== id) return;
  if (immediate) { session.process.kill('SIGKILL'); return; }
  if (session.stopping) return;
  session.stopping = true;
  // Nothing has been heard yet, and the helper could only answer once its speech model is loaded.
  if (!session.listening) { session.process.kill('SIGKILL'); return; }
  session.deadline = setTimeout(function stopStalledHelper() {
    earFailed(session, 'The microphone took too long to finish. What you said was kept.');
    session.process.kill('SIGKILL');
  }, EAR_STOP_MS).unref();
  session.process.kill('SIGTERM');
}

const DEFAULT_RECORDINGS_DIR = join(HOME, DEFAULT_RECORDINGS_FOLDER);
const FALLBACK_RECORDINGS_DIR = join(JOY_HOME, 'recordings');
let recordingsDir = DEFAULT_RECORDINGS_DIR;
const RECORDING_NOTE_MS = 5000;
let recording: { id: string; saved: Promise<void> } | undefined;

// Joy is off screen while it records, so the menu bar shows that it is listening.
function startRecording(): void {
  if (quitting || ear || recording) return;
  const id = randomUUID();
  const words = new Recording(recordingsDir, FALLBACK_RECORDINGS_DIR);
  const note = new Tray(nativeImage.createEmpty());
  note.setTitle('● Recording');
  note.setToolTip('Press ⌃⌥Space or click here to stop and save');
  note.on('click', function stop(): void { stopEar(id); });
  const { promise: exited, resolve: exit } = Promise.withResolvers<void>();
  let problem: string | undefined;
  recording = { id, saved: exited.then(save) };
  startEar(id, function hear(line): void {
    if (line.type === 'text') words.hear(String(line.text), line.final === true);
    else if (line.type === 'error') problem = String(line.text);
    else if (line.text === 'exited') exit();
  });

  async function save(): Promise<void> {
    let path: string | undefined;
    try { path = await words.finish(); }
    catch (error) { problem = `Joy could not save the recording: ${(error as Error).message}`; }
    recording = undefined;
    if (problem) void dialog.showMessageBox({ type: 'warning', message: 'The recording stopped early', detail: path ? `${problem}\n\nSaved in ${path}` : problem });
    note.setTitle(path ? 'Recording saved' : 'Nothing recorded');
    note.setToolTip(path ?? '');
    note.removeAllListeners('click');
    if (path) note.on('click', function reveal(): void { shell.showItemInFolder(path); });
    setTimeout(function remove(): void { note.destroy(); }, RECORDING_NOTE_MS).unref();
  }
}

async function showRecordings(): Promise<void> {
  const dir = recordingsDir;
  const failed = await mkdir(dir, { recursive: true }).then(() => shell.openPath(dir), () => 'no folder');
  if (failed) await shell.openPath(FALLBACK_RECORDINGS_DIR);
}

ipcMain.on('recordings-folder', function onRecordingsFolder(event, path: unknown): void {
  if (fromWindow(event) && (path === null || (isPath(path) && isAbsolute(path)))) recordingsDir = path ?? DEFAULT_RECORDINGS_DIR;
});
ipcMain.handle('choose-recordings-folder', async function onChooseRecordingsFolder(event): Promise<string | undefined> {
  if (quitting || !fromWindow(event) || !win) return undefined;
  const { filePaths } = await dialog.showOpenDialog(win, { defaultPath: recordingsDir, buttonLabel: 'Save Here', properties: ['openDirectory', 'createDirectory'] });
  return filePaths[0];
});
ipcMain.on('show-recordings', function onShowRecordings(event): void {
  if (fromWindow(event)) void showRecordings();
});
ipcMain.on('ear-record', function onEarRecord(event): void {
  if (fromWindow(event)) startRecording();
});
ipcMain.on('ear-stop', function onEarStop(event, id: unknown): void {
  if (fromWindow(event) && isDictationId(id)) stopEar(id);
});

app.on('before-quit', function quit(event): void {
  if (quitting) return;
  event.preventDefault();
  if (confirmingQuit) return;
  confirmingQuit = true;
  void finishQuit().catch(function failed(): void {
    console.warn('Joy could not complete the quit request.');
  }).finally(function dismiss(): void {
    confirmingQuit = false;
    windowCloseRequested = false;
  });
});

async function finishQuit(): Promise<void> {
  if (!windowCloseRequested && !await confirmQuitIfActive()) return;
  if (quitting) return;
  await saveWindow();
  await updates?.replace();
  if (win) await leaveFullScreenSpace(win);
  await endLeftovers(join(BIN_DIR, 'joy-end'), await terminalDaemon());
  if (quitting) return;
  console.info('Joy is quitting through the app lifecycle.');
  stopHelpers(false);
  app.quit();
}

async function saveWindow(): Promise<void> {
  stopEar(recording?.id);
  await recording?.saved;
  if (win && !win.isDestroyed() && isJoyPage(win.webContents.getURL(), UI_ORIGIN)) {
    await Promise.all([
      placementLoaded ? saveWindowPlacement(win) : undefined,
      awakeLoaded ? saveAwakeDuration(win, stayup.duration) : undefined,
      saveTerminalResume(win),
    ]);
  }
  session.defaultSession.flushStorageData();
}

async function restartWindow(): Promise<void> {
  await saveWindow();
  if (win) await leaveFullScreenSpace(win);
  if (quitting) return;
  stopHelpers(true);
  app.relaunch({ args: process.argv.slice(1).filter((arg) => !COMMAND.test(arg)) });
  app.exit(0);
}

function quitWithoutAsking(): void {
  if (windowCloseRequested || quitting) return;
  windowCloseRequested = true;
  app.quit();
}

async function confirmQuitIfActive(): Promise<boolean> {
  const activity = ear ? 'active' : await quitActivity();
  if (quitting) return false;
  if (activity === 'idle' && !ear) return true;
  const options: MessageBoxOptions = {
    type: 'warning', message: 'Quit Joy?',
    detail: activity === 'unknown' ? 'Joy could not check for running work. Quitting ends open terminal sessions.' : 'Quitting ends running terminal sessions and stops active work.',
    buttons: ['Keep Running', 'Quit Joy'], defaultId: 0, cancelId: 0,
  };
  const { response } = await (win?.isVisible() && !win.isMinimized() ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
  return response === 1;
}

function stopHelpers(keepTerminals: boolean): void {
  quitting = true;
  services.stop({ keepTerminals });
  conditions.stop();
  menuBar.stop();
  stopEar(ear?.id, true);
  stayup.set(null);
}

ipcMain.handle('ear-talk-key', function onTalkKeyState(event): boolean | undefined {
  return fromWindow(event) ? talkKeyReady : undefined;
});
ipcMain.handle('weather-conditions', function currentConditions(event): Conditions | undefined {
  if (quitting || !fromWindow(event)) return undefined;
  conditions.start();
  return conditions.current;
});
const MAX_CITY_CHARS = 100;
function isCity(value: unknown): value is City {
  if (typeof value !== 'object' || value === null) return false;
  const { latitude, longitude } = value as Partial<City>;
  return typeof latitude === 'number' && Math.abs(latitude) <= 90 && typeof longitude === 'number' && Math.abs(longitude) <= 180;
}
ipcMain.on('weather-city', function onWeatherCity(event, city: unknown): void {
  if (!quitting && fromWindow(event) && (city === null || isCity(city))) conditions.setCity(city);
});
ipcMain.handle('city-search', function onCitySearch(event, name: unknown): Promise<City[]> | undefined {
  if (quitting || !fromWindow(event) || typeof name !== 'string' || name.length > MAX_CITY_CHARS) return undefined;
  return searchCities(name);
});
ipcMain.handle('window-full-screen', function windowFullScreen(event): boolean | undefined {
  return fromWindow(event) ? win?.isFullScreen() : undefined;
});
// Hidden also means covered by other windows, which only the page is told.
ipcMain.on('window-visible', function onVisible(event, visible: unknown): void {
  if (quitting || !fromWindow(event) || typeof visible !== 'boolean') return;
  trackResume?.(visible);
  conditions.watch(visible);
});
ipcMain.on('window-front', function comeToFront(event): void {
  if (fromWindow(event)) app.focus({ steal: true });
});
ipcMain.handle('window-picture', function windowPicture(event, area: unknown): Promise<Uint8Array | undefined> | undefined {
  return fromWindow(event) ? takePicture(event.sender, area) : undefined;
});
ipcMain.on('stats-choice', function onStatsChoice(event, choice: unknown): void {
  if (quitting || !fromWindow(event) || typeof choice !== 'object' || choice === null) return;
  const { numbers, graphs, alert, clipboard } = choice as Partial<StatsChoice>;
  menuBar.choose({ numbers: numbers === true, graphs: graphs === true, alert: alert === true, clipboard: Number.isSafeInteger(clipboard) ? clipboard! : 0 });
});
ipcMain.on('stats-picture', function onStatsPicture(event, picture: unknown): void {
  if (fromWindow(event) && picture instanceof Uint8Array) menuBar.show(picture);
});
ipcMain.on('stats-ready', function onStatsReady(event, height: unknown): void { menuBar.ready(event, height); });
ipcMain.on('clip-copy', function onClipCopy(event, id: unknown): void { menuBar.copyClip(event, id); });
ipcMain.on('clips-clear', function onClipsClear(event): void { menuBar.clearClips(event); });
ipcMain.on('stats-graphs', function onStatsGraphs(event): void { menuBar.showGraphs(event); });
ipcMain.handle('stats-alert', function onStatsAlert(event): string | undefined { return menuBar.reasonFor(event); });

const MAX_LINK_PATHS = 200;
const MAX_PATH_CHARS = 4096;
function isPath(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_PATH_CHARS && !value.includes('\0');
}
function filePosition(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : undefined;
}
ipcMain.handle('find-files', function onFindFiles(event, cwd: unknown, paths: unknown): Promise<(string | undefined)[]> | undefined {
  if (!fromWindow(event) || typeof cwd !== 'string' || !Array.isArray(paths) || paths.length > MAX_LINK_PATHS || !paths.every(isPath)) return undefined;
  return findFiles(cwd, paths);
});
ipcMain.handle('on-studio', function onStudio(event, terminal: unknown): Promise<boolean> | undefined {
  return fromWindow(event) && typeof terminal === 'string' ? isOnStudio(CONTROL_DIR, terminal) : undefined;
});
ipcMain.handle('send-to-studio', function onSendToStudio(event, files: unknown): Promise<string[]> | undefined {
  return fromWindow(event) && Array.isArray(files) && files.every(isOutgoingFile) ? sendToStudio(files) : undefined;
});
ipcMain.on('open-file', function onOpenFile(event, path: unknown, line: unknown, column: unknown): void {
  if (!fromWindow(event) || !isPath(path) || !isAbsolute(path)) return;
  void openFile(path, filePosition(line), filePosition(column), function reveal(file): void { shell.showItemInFolder(file); });
});
ipcMain.on('app-icon', function onAppIcon(event, name: unknown): void {
  if (fromWindow(event) && (name === 'sharingan' || name === 'rasengan')) app.dock?.setIcon(join(APP_DIR, 'icons', `${name}.png`));
});

ipcMain.on('ear-microphone', function onMicrophone(event, id: unknown): void {
  if (fromWindow(event) && (id === null || typeof id === 'string')) microphoneId = id;
});
ipcMain.handle('microphones', function onMicrophones(event): Promise<Microphones | undefined> | undefined {
  return !quitting && fromWindow(event) ? listMicrophones(EAR) : undefined;
});
ipcMain.handle('microphone-access', function onMicrophoneAccess(event): PermissionStatus | undefined {
  return fromWindow(event) ? microphoneAccess() : undefined;
});
ipcMain.handle('microphone-allow', function onMicrophoneAllow(event): Promise<PermissionStatus> | undefined {
  return !quitting && fromWindow(event) ? allowMicrophone() : undefined;
});
// From source, macOS would open a bare Electron at login.
ipcMain.handle('at-login', function onAtLogin(event): AtLogin | undefined {
  return app.isPackaged && fromWindow(event) ? atLogin() : undefined;
});
ipcMain.handle('at-login-set', function onSetAtLogin(event, on: unknown): AtLogin | undefined {
  return app.isPackaged && fromWindow(event) && typeof on === 'boolean' ? setAtLogin(on) : undefined;
});
ipcMain.on('login-items', function onLoginItems(event): void {
  if (fromWindow(event)) void shell.openExternal('x-apple.systempreferences:com.apple.LoginItems-Settings.extension');
});
ipcMain.on('main-quit', function onMainQuit(event): void {
  if (!fromWindow(event)) return;
  console.info('Joy quit requested with no terminals open.');
  app.quit();
});

function isAwakeDuration(duration: unknown): duration is AwakeDuration | null {
  return duration === null || AWAKE_DURATIONS.some(function matches(option): boolean { return option === duration; });
}
ipcMain.handle('awake-state', function awakeState(event): AwakeDuration | null | undefined {
  return fromWindow(event) ? stayup.duration : undefined;
});
ipcMain.on('awake-set', function setAwake(event, duration: unknown, onlyWhileActive?: unknown): void {
  if (quitting || !fromWindow(event) || !isAwakeDuration(duration)) return;
  if (onlyWhileActive === true && stayup.duration === null) return;
  awakeLoaded = true;
  stayup.set(duration);
});

ipcMain.handle('update-state', function updateState(event): UpdateState | undefined {
  return fromWindow(event) ? updates?.state : undefined;
});
ipcMain.on('update-now', function onUpdate(event): void {
  if (!quitting && fromWindow(event)) void updates?.prepare();
});
ipcMain.on('update-install', function onInstall(event): void {
  if (!quitting && fromWindow(event)) void updates?.install();
});

// Nobody is typing behind a locked screen.
async function installWhileAway(): Promise<void> {
  if (quitting || ear || updates?.state.status !== 'ready' || await services.hasWaitingPreviews()) return;
  await updates.install();
}

function showUpdates(): void {
  showMain();
  win?.webContents.send('update-open');
  void updates?.prepare();
}

function closeTerminals(scope: 'one' | 'all'): void {
  if (win?.isFocused()) win.webContents.send('terminal-close', scope);
}

// Replaces the default menu so ⌘W and ⇧⌘W close terminal panes; ⌘W with none left quits Joy.
function installMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Joy', submenu: [
      { role: 'about' }, { label: 'Check for Updates…', enabled: Boolean(updates), click: showUpdates }, { type: 'separator' },
      { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
    ] },
    { label: 'File', submenu: [
      { label: 'Close Terminal', accelerator: 'CommandOrControl+W', click: function one() { closeTerminals('one'); } },
      { label: 'Close All Terminals', accelerator: 'CommandOrControl+Shift+W', click: function all() { closeTerminals('all'); } },
      { type: 'separator' },
      { label: 'Show Recordings', click: function recordings() { void showRecordings(); } },
    ] },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] },
  ]));
}

app.whenReady().then(function ready() {
  installMenu();
  serveUi(join(APP_DIR, 'web'));
  services.start().then(function started(core): void {
    link = core;
    showMain();
  }, function failed(error: Error): void {
    console.error(error.message);
    dialog.showErrorBox('Joy could not start', `${error.message} See ${LOG_DIR}.`);
    app.exit(1);
  });
  globalShortcut.register('CommandOrControl+Shift+J', showMain);
  talkKeyReady = globalShortcut.register(TALK_KEY, onTalkKey);
  powerMonitor.on('lock-screen', () => void installWhileAway());
});

app.on('second-instance', function again(_event, argv): void {
  const command = readCommand(argv);
  if (command === 'restart-core') services.restartCore();
  else if (command === 'restart-window') void restartWindow();
  else if (command === 'stop') quitWithoutAsking();
  else showMain();
});
app.on('activate', showMain);
app.on('browser-window-focus', () => void updates?.checkIfDue());
app.on('window-all-closed', function keep() { return undefined; });
app.on('will-quit', function cleanup() { globalShortcut.unregisterAll(); });
process.on('SIGTERM', quitWithoutAsking);
