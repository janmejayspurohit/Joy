import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AppIcon, City } from '../core/settings.ts';
import type { AwakeDuration } from '../web/src/awake.ts';
import type { AtLogin, Microphones, PermissionStatus } from '../web/src/permissions.ts';
import type { UpdateState } from '../web/src/updates.ts';
import type { Conditions } from '../web/src/weather/conditions.ts';
import type { OutgoingFile } from '../web/src/terminals/fileDrop.ts';
import type { Clip } from '../web/src/stats/clips.ts';
import type { Numbers, Pressure, Sample } from '../web/src/stats/stats.ts';
import { isJoyPage } from './desktopPolicy.ts';
import type { StatsChoice } from './menuBar.ts';

function arg(name: string): string {
  const hit = process.argv.find(function m(a) { return a.startsWith(`--${name}=`); });
  return hit ? hit.slice(name.length + 3) : '';
}

function listen<T>(channel: string, fn: (value: T) => void): () => void {
  const handler = function handler(_event: unknown, value: T): void { fn(value); };
  ipcRenderer.on(channel, handler);
  return function off(): void { ipcRenderer.removeListener(channel, handler); };
}

const joy = {
  port: Number(arg('joy-port')),
  token: arg('joy-token'),
  pathForDroppedFile: function pathForDroppedFile(file: File): string { return webUtils.getPathForFile(file); },
  isOnStudio: function isOnStudio(terminal: string): Promise<boolean | undefined> { return ipcRenderer.invoke('on-studio', terminal); },
  sendToStudio: function sendToStudio(files: OutgoingFile[]): Promise<string[] | undefined> { return ipcRenderer.invoke('send-to-studio', files); },
  conditions: function conditions(): Promise<Conditions | undefined> { return ipcRenderer.invoke('weather-conditions'); },
  onConditions: function onConditions(fn: (conditions: Conditions) => void): () => void { return listen('weather-conditions', fn); },
  setCity: function setCity(city: City | null): void { ipcRenderer.send('weather-city', city); },
  searchCities: function searchCities(name: string): Promise<City[] | undefined> { return ipcRenderer.invoke('city-search', name); },
  takePicture: function takePicture(area: { x: number; y: number; width: number; height: number }): Promise<Uint8Array | undefined> { return ipcRenderer.invoke('window-picture', area); },
  // After a drop, the app the file came from still has the keyboard.
  comeToFront: function comeToFront(): void { ipcRenderer.send('window-front'); },
  onFullScreen: function onFullScreen(fn: (full: boolean) => void): () => void {
    let awaitingInitial = true;
    const off = listen<boolean>('window-full-screen', function changed(full) { awaitingInitial = false; fn(full); });
    void ipcRenderer.invoke('window-full-screen').then(function initial(full: unknown): void {
      if (awaitingInitial && typeof full === 'boolean') fn(full);
    }, () => undefined);
    return function stop(): void { awaitingInitial = false; off(); };
  },
  onTerminalClose: function onTerminalClose(fn: (scope: 'one' | 'all') => void): () => void { return listen('terminal-close', fn); },
  setIcon: function setIcon(name: AppIcon): void { ipcRenderer.send('app-icon', name); },
  atLogin: function atLogin(): Promise<AtLogin | undefined> { return ipcRenderer.invoke('at-login'); },
  setAtLogin: function setAtLogin(on: boolean): Promise<AtLogin | undefined> { return ipcRenderer.invoke('at-login-set', on); },
  showLoginItems: function showLoginItems(): void { ipcRenderer.send('login-items'); },
  quit: function quit(): void { ipcRenderer.send('main-quit'); },
  findFiles: function findFiles(cwd: string, paths: string[]): Promise<(string | undefined)[]> { return ipcRenderer.invoke('find-files', cwd, paths); },
  openFile: function openFile(path: string, line?: number, column?: number): void { ipcRenderer.send('open-file', path, line, column); },
};

const awake = {
  state: function state(): Promise<AwakeDuration | null> { return ipcRenderer.invoke('awake-state'); },
  set: function set(duration: AwakeDuration | null, onlyWhileActive?: boolean): void { ipcRenderer.send('awake-set', duration, onlyWhileActive); },
  onState: function onState(fn: (duration: AwakeDuration | null) => void): () => void { return listen('awake-state', fn); },
};

const stats = {
  choose: function choose(choice: StatsChoice): void { ipcRenderer.send('stats-choice', choice); },
  onNumbers: function onNumbers(fn: (numbers: Numbers) => void): () => void { return listen('stats-numbers', fn); },
  show: function show(picture: Uint8Array): void { ipcRenderer.send('stats-picture', picture); },
  ready: function ready(height?: number): void { ipcRenderer.send('stats-ready', height); },
  onSample: function onSample(fn: (next: { samples: Sample[]; pressure: Pressure }) => void): () => void { return listen('stats-sample', fn); },
  alert: function alert(): Promise<string | undefined> { return ipcRenderer.invoke('stats-alert'); },
  showGraphs: function showGraphs(): void { ipcRenderer.send('stats-graphs'); },
  onClips: function onClips(fn: (clips: Clip[]) => void): () => void { return listen('clips', fn); },
  copyClip: function copyClip(id: number): void { ipcRenderer.send('clip-copy', id); },
  clearClips: function clearClips(): void { ipcRenderer.send('clips-clear'); },
};

const updates = {
  state: function state(): Promise<UpdateState | undefined> { return ipcRenderer.invoke('update-state'); },
  onState: function onState(fn: (state: UpdateState) => void): () => void { return listen('update-state', fn); },
  onOpen: function onOpen(fn: () => void): () => void { return listen('update-open', fn); },
  update: function update(): void { ipcRenderer.send('update-now'); },
  install: function install(): void { ipcRenderer.send('update-install'); },
};

const ear = {
  start: function start(id: string): void { ipcRenderer.send('ear-start', id); },
  stop: function stop(id: string): void { ipcRenderer.send('ear-stop', id); },
  record: function record(): void { ipcRenderer.send('ear-record'); },
  on: function on(fn: (line: unknown) => void): () => void { return listen('ear', fn); },
  microphones: function microphones(): Promise<Microphones | undefined> { return ipcRenderer.invoke('microphones'); },
  setMicrophone: function setMicrophone(id: string | null): void { ipcRenderer.send('ear-microphone', id); },
  setRecordingsFolder: function setRecordingsFolder(path: string | null): void { ipcRenderer.send('recordings-folder', path); },
  chooseRecordingsFolder: function chooseRecordingsFolder(): Promise<string | undefined> { return ipcRenderer.invoke('choose-recordings-folder'); },
  showRecordings: function showRecordings(): void { ipcRenderer.send('show-recordings'); },
  access: function access(): Promise<PermissionStatus | undefined> { return ipcRenderer.invoke('microphone-access'); },
  allow: function allow(): Promise<PermissionStatus | undefined> { return ipcRenderer.invoke('microphone-allow'); },
  talkKey: function talkKey(): Promise<boolean | undefined> { return ipcRenderer.invoke('ear-talk-key'); },
  onTalkKey: function onTalkKey(fn: () => void): () => void { return listen('ear-talk', fn); },
};

if (process.isMainFrame && isJoyPage(location.href, arg('joy-ui-origin'))) {
  contextBridge.exposeInMainWorld('joy', joy);
  contextBridge.exposeInMainWorld('joyAwake', awake);
  contextBridge.exposeInMainWorld('joyEar', ear);
  contextBridge.exposeInMainWorld('joyStats', stats);
  contextBridge.exposeInMainWorld('joyUpdates', updates);
  document.addEventListener('visibilitychange', () => ipcRenderer.send('window-visible', !document.hidden));
}
