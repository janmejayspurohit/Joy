import type { PreviewReply } from './preview/PreviewGallery.tsx';
import { useSyncExternalStore } from 'react';
import type { PreviewFile, PreviewGallery } from '../../core/preview.ts';
import type { Settings } from '../../core/settings.ts';
import { SCROLLBACK_CODE_UNITS } from '../../ptyd/scrollback.ts';
import { FLOW_ACK_CHARS } from '../../ptyd/flow.ts';

export type { City, Microphone, Settings, TerminalColors } from '../../core/settings.ts';
export type PtyInfo = { id: string; title: string; cwd: string; exit?: number };
export type PtyMsg = { ev: string; id?: string; offset?: number; chunk?: string; replay?: boolean; subscription?: number; term?: PtyInfo; terms?: PtyInfo[]; code?: number; message?: string };

export type Snapshot = {
  connected: boolean;
  home: string;
  settings: Settings | undefined;
  previews: PreviewGallery[];
  // The first file of a preview that just opened. A new version of a plan has a new file.
  previewNotice: string | undefined;
  ptys: PtyInfo[];
  ptyListReady: boolean;
  ptyListUnavailable: boolean;
  lastError: string | undefined;
};

type Listener = () => void;
type PtySize = { cols: number; rows: number };
export type PtyReplayStatus = 'detached' | 'replaying' | 'live' | 'unavailable';
type PtyReplay = { subscription: number; timer: ReturnType<typeof setTimeout>; retried: boolean };
type PtyView = {
  state: PtyReplayStatus;
  replay?: PtyReplay;
  offset?: number;
  acked: number;
  pending: number;
  stale?: boolean;
  size?: PtySize;
  write: (chunk: string, replay: boolean, parsed: () => void) => void;
  status?: (state: PtyReplayStatus) => void;
};

const PTY_RECONNECTING = 'The terminal daemon is reconnecting.';
const PTY_LIST_TIMEOUT_MS = 2000;
const PTY_REPLAY_TIMEOUT_MS = 3000;
const PTY_REPLAY_STALLED = 'A terminal pane did not reconnect.';
const PTY_REDRAW_MS = 150;
const PTY_HIDDEN_BACKLOG_CHARS = 1024 * 1024;
const PREVIEW_CONFIRM_TIMEOUT_MS = 15_000;
const PREVIEW_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PREVIEW_KINDS = new Set(['image', 'animation', 'pdf', 'video', 'html', 'markdown', 'document']);

function pageHidden(): boolean {
  return globalThis.document?.hidden === true;
}

function isPreviewFile(value: unknown): value is PreviewFile {
  if (!value || typeof value !== 'object') return false;
  const file = value as Partial<PreviewFile>;
  return typeof file.id === 'string' && PREVIEW_ID.test(file.id) && typeof file.name === 'string' &&
    typeof file.kind === 'string' && PREVIEW_KINDS.has(file.kind) && (file.title === undefined || typeof file.title === 'string');
}

function readPreview(value: unknown): PreviewGallery | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const gallery = value as Partial<PreviewGallery>;
  if (typeof gallery.id !== 'string' || !PREVIEW_ID.test(gallery.id) || !Array.isArray(gallery.files)) return undefined;
  if (!gallery.files.length || gallery.files.length > 12 || !gallery.files.every(isPreviewFile)) return undefined;
  return { ...gallery, id: gallery.id, files: gallery.files, opened: Number(gallery.opened) };
}

function readPreviews(values: unknown): PreviewGallery[] {
  return Array.isArray(values) ? values.flatMap(value => readPreview(value) ?? []) : [];
}

function matchesPtyReplay(replay: PtyReplay | undefined, subscription: number | undefined): boolean {
  return replay !== undefined && (subscription === replay.subscription || (subscription === undefined && !replay.retried));
}

class CoreClient {
  #ws: WebSocket | undefined;
  #listeners = new Set<Listener>();
  #ptyListeners = new Set<(m: PtyMsg) => void>();
  #ptyViews = new Map<string, PtyView>();
  #nextPtySubscription = 0;
  #ptyListTimer: ReturnType<typeof setTimeout> | undefined;
  #previewRequests = new Map<string, (error?: string) => void>();
  snap: Snapshot = {
    connected: false, home: '', settings: undefined, previews: [], previewNotice: undefined,
    ptys: [], ptyListReady: false, ptyListUnavailable: false, lastError: undefined,
  };

  connect(): void {
    if (this.#ws) return;
    const cfg = window.joy;
    if (!cfg?.port) { this.#set({ lastError: 'Open Joy from its window: no Core address.' }); return; }
    globalThis.document?.addEventListener('visibilitychange', this.#visibilityChanged);
    const ws = new WebSocket(`ws://127.0.0.1:${cfg.port}`);
    this.#ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: cfg.token }));
    ws.onmessage = (raw) => {
      if (this.#ws === ws) this.#onMessage(JSON.parse(String(raw.data)) as Record<string, unknown>);
    };
    ws.onclose = () => {
      if (this.#ws !== ws) return;
      this.#ws = undefined;
      this.#cancelPtyList();
      this.#ptyViews.forEach((view) => this.#setPtyState(view, 'detached'));
      this.#set({ connected: false, ptyListReady: false, ptyListUnavailable: false });
      this.#previewRequests.forEach((finish) => finish('Joy disconnected before confirming your choices. Try again when it reconnects.'));
      setTimeout(() => this.connect(), 800);
    };
  }

  #onMessage(m: Record<string, unknown>): void {
    if (m.t === 'hello') {
      this.#set({
        connected: true, home: String(m.home ?? ''), settings: m.settings as Settings,
        previews: readPreviews(m.previews), previewNotice: undefined,
      });
      this.#requestPtyList();
      return;
    }
    if (m.t === 'preview') {
      this.#set({ previews: readPreviews(m.previews), previewNotice: readPreview(m.preview)?.files[0].id });
      return;
    }
    if (m.t === 'preview.select.result' && typeof m.request === 'string') {
      this.#previewRequests.get(m.request)?.(typeof m.error === 'string' ? m.error : undefined);
      return;
    }
    if (m.t === 'settings') { this.#set({ settings: m.settings as Settings }); return; }
    if (m.t === 'error') { this.showError(String(m.message)); return; }
    if (m.t === 'pty') this.#onPty(m as unknown as PtyMsg);
  }

  #onPty(m: PtyMsg): void {
    if (m.ev === 'resync' || (m.ev === 'error' && m.message === PTY_RECONNECTING)) {
      this.#ptyViews.forEach((view) => this.#setPtyState(view, 'detached'));
      if (this.snap.ptyListReady) this.#set({ ptyListReady: false });
      this.#requestPtyList();
      return;
    }
    if (m.ev === 'error' && typeof m.message === 'string') {
      const view = m.id ? this.#ptyViews.get(m.id) : undefined;
      if ((view?.replay || m.subscription !== undefined) && !matchesPtyReplay(view?.replay, m.subscription)) return;
      this.#set({ lastError: m.message });
      if (view?.replay) {
        this.#setPtyState(view, 'unavailable');
        this.#startNextPtyView();
      }
    }
    if (m.ev === 'list' && Array.isArray(m.terms)) {
      this.#cancelPtyList();
      const ids = new Set(m.terms.map(({ id }) => id));
      this.#ptyViews.forEach((view, id) => {
        if (ids.has(id)) return;
        view.offset = undefined;
        this.#setPtyState(view, 'detached');
      });
      this.#set({ ptys: m.terms, ptyListReady: true, ptyListUnavailable: false });
      this.#startNextPtyView();
    }
    if (m.ev === 'opened' && m.term) {
      this.#set({ ptys: [...this.snap.ptys.filter((p) => p.id !== m.term?.id), m.term] });
      this.#startNextPtyView();
    }
    if (m.ev === 'cwd' && m.term) {
      const { id, cwd } = m.term;
      this.#set({ ptys: this.snap.ptys.map(pty => pty.id === id ? { ...pty, cwd } : pty) });
    }
    if (m.ev === 'closed' && m.id) {
      const view = this.#ptyViews.get(m.id);
      if (view) this.#cancelPtyReplay(view);
      this.#ptyViews.delete(m.id);
      this.#set({ ptys: this.snap.ptys.filter((p) => p.id !== m.id) });
      this.#startNextPtyView();
    }
    if (m.ev === 'exit') this.#set({ ptys: this.snap.ptys.map((p) => (p.id === m.id ? { ...p, exit: m.code } : p)) });
    if (m.ev === 'data') this.#ptyData(m);
    this.#ptyListeners.forEach((fn) => fn(m));
  }

  #cancelPtyList(): void {
    clearTimeout(this.#ptyListTimer);
    this.#ptyListTimer = undefined;
  }

  #requestPtyList(retried = false): void {
    const ws = this.#ws;
    const { connected, ptyListReady, ptyListUnavailable } = this.snap;
    if (!connected || ptyListReady || ptyListUnavailable || ws?.readyState !== WebSocket.OPEN || this.#ptyListTimer !== undefined) return;

    const timer = setTimeout(() => {
      if (this.#ptyListTimer !== timer || this.#ws !== ws) return;
      this.#ptyListTimer = undefined;
      if (ws.readyState !== WebSocket.OPEN) return;
      if (retried) this.#set({ ptyListUnavailable: true });
      else this.#requestPtyList(true);
    }, PTY_LIST_TIMEOUT_MS);
    this.#ptyListTimer = timer;
    this.send({ t: 'pty', op: 'list' });
  }

  #startNextPtyView(): void {
    const { connected, ptyListReady, ptys } = this.snap;
    if (!connected || !ptyListReady || this.#ws?.readyState !== WebSocket.OPEN) return;
    if (this.#ptyViews.values().some((view) => view.state === 'replaying')) return;
    for (const { id } of ptys) {
      const view = this.#ptyViews.get(id);
      if (view?.state !== 'detached') continue;
      this.#beginPtyReplay(id, view, false);
      return;
    }
  }

  #cancelPtyReplay(view: PtyView): void {
    clearTimeout(view.replay?.timer);
    view.replay = undefined;
  }

  #setPtyState(view: PtyView, state: PtyReplayStatus): void {
    if (view.state === state) return;
    if (state !== 'replaying') this.#cancelPtyReplay(view);
    view.state = state;
    view.status?.(state);
  }

  #beginPtyReplay(id: string, view: PtyView, retried: boolean): void {
    this.#cancelPtyReplay(view);
    const subscription = ++this.#nextPtySubscription;
    const timer = setTimeout(() => this.#expirePtyReplay(id, view, subscription), PTY_REPLAY_TIMEOUT_MS);
    view.replay = { subscription, timer, retried };
    this.#setPtyState(view, 'replaying');
    if (this.#ptyViews.get(id) === view && view.replay?.subscription === subscription) {
      this.send({ t: 'pty', op: 'attach', id, fromOffset: 0, subscription, flow: true });
    }
  }

  #expirePtyReplay(id: string, view: PtyView, subscription: number): void {
    if (this.#ptyViews.get(id) !== view || view.replay?.subscription !== subscription) return;
    if (!this.snap.connected || !this.snap.ptyListReady || this.#ws?.readyState !== WebSocket.OPEN) {
      this.#setPtyState(view, 'detached');
      return;
    }
    if (!view.replay.retried) {
      this.#beginPtyReplay(id, view, true);
      return;
    }
    this.send({ t: 'pty', op: 'detach', id });
    this.#setPtyState(view, 'unavailable');
    this.#set({ lastError: PTY_REPLAY_STALLED });
    this.#startNextPtyView();
  }

  #ptyData({ id, chunk, offset, replay, subscription }: PtyMsg): void {
    if (!id || chunk === undefined || offset === undefined) return;
    const view = this.#ptyViews.get(id);
    if (!view) return;
    if (replay) {
      if (!matchesPtyReplay(view.replay, subscription)) return;
      this.#setPtyState(view, 'live');
      if (this.#ptyViews.get(id) !== view) return;
      view.stale = false;
      view.acked = offset;
      if (offset !== view.offset) {
        const missed = offset - (view.offset ?? offset);
        // Only the prefix can contain reconstructed terminal modes.
        const append = missed > 0 && missed <= Math.min(chunk.length, SCROLLBACK_CODE_UNITS);
        this.#writePty(id, view, append ? chunk.slice(-missed) : chunk, !append, offset);
      }
      view.offset = offset;
      if (view.size) this.send({ t: 'pty', op: 'resize', id, ...view.size });
      this.#startNextPtyView();
      return;
    }
    // The replay includes output sent before ptyd handled the attach.
    if (view.state !== 'live' || view.offset === undefined || offset <= view.offset) return;
    // A hidden window parses slowly: acknowledge on receipt so the command keeps running, and stop drawing past a backlog.
    if (pageHidden()) {
      this.#ackPty(id, view, offset);
      view.stale ||= view.pending > PTY_HIDDEN_BACKLOG_CHARS;
    }
    if (view.stale) return;
    const length = offset - view.offset;
    if (length > chunk.length) {
      // Without the detach the daemon keeps waiting on output this pane ignores.
      this.send({ t: 'pty', op: 'detach', id });
      this.#setPtyState(view, 'detached');
      this.#startNextPtyView();
      return;
    }
    this.#writePty(id, view, chunk.slice(-length), false, offset);
    view.offset = offset;
  }

  #writePty(id: string, view: PtyView, chunk: string, replay: boolean, offset: number): void {
    view.pending += chunk.length;
    view.write(chunk, replay, () => {
      view.pending -= chunk.length;
      this.#ackPty(id, view, offset);
    });
  }

  #ackPty(id: string, view: PtyView, offset: number): void {
    if (this.#ptyViews.get(id) !== view || view.state !== 'live' || offset - view.acked < FLOW_ACK_CHARS) return;
    view.acked = offset;
    this.send({ t: 'pty', op: 'ack', id, offset });
  }

  #visibilityChanged = (): void => {
    const hidden = pageHidden();
    this.#ptyViews.forEach((view, id) => {
      if (hidden) {
        if (view.offset !== undefined) this.#ackPty(id, view, view.offset);
        return;
      }
      if (!view.stale) return;
      view.stale = false;
      this.send({ t: 'pty', op: 'detach', id });
      this.#setPtyState(view, 'detached');
    });
    if (!hidden) this.#startNextPtyView();
  };

  #set(patch: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...patch };
    this.#listeners.forEach((fn) => fn());
  }

  send(m: Record<string, unknown>): void {
    if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(m));
  }

  previewMediaUrl(id: string): string {
    return `http://127.0.0.1:${window.joy?.port}/preview-media/${encodeURIComponent(id)}`;
  }

  async confirmPreview(id: string, { images: pictures, ...reply }: PreviewReply): Promise<void> {
    const images = await Promise.all(pictures.map(async (file) => new Uint8Array(await file.arrayBuffer()).toBase64()));
    const ws = this.#ws;
    if (!this.snap.connected || ws?.readyState !== WebSocket.OPEN) throw new Error('Joy is reconnecting. Try submitting again.');
    if (!this.snap.previews.some(preview => preview.id === id)) throw new Error('This preview selection is no longer available.');
    const request = crypto.randomUUID();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish('Joy did not confirm your choices. Try submitting again.'), PREVIEW_CONFIRM_TIMEOUT_MS);
      const finish = (error?: string): void => {
        clearTimeout(timer);
        this.#previewRequests.delete(request);
        if (error) reject(new Error(error));
        else resolve();
      };
      this.#previewRequests.set(request, finish);
      this.send({ t: 'preview.select', request, id, ...reply, images });
    });
  }

  subscribe = (fn: Listener): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };

  onPty(fn: (m: PtyMsg) => void): () => void {
    this.#ptyListeners.add(fn);
    return () => this.#ptyListeners.delete(fn);
  }

  acceptsPtyInput(id: string): boolean {
    return this.#ptyViews.get(id)?.state === 'live';
  }

  retryPtyList(): void {
    if (!this.snap.ptyListUnavailable || !this.snap.connected || this.#ws?.readyState !== WebSocket.OPEN) return;
    this.#set({ ptyListUnavailable: false });
    this.#requestPtyList();
  }

  retryPty(id: string): void {
    if (this.snap.ptyListUnavailable) {
      this.retryPtyList();
      return;
    }
    const view = this.#ptyViews.get(id);
    if (view?.state !== 'unavailable') return;
    this.#setPtyState(view, 'detached');
    if (this.snap.lastError === PTY_REPLAY_STALLED && !this.#ptyViews.values().some((pane) => pane.state === 'unavailable')) this.clearError();
    this.#startNextPtyView();
  }

  resizePty(id: string, cols: number, rows: number): void {
    const view = this.#ptyViews.get(id);
    if (!view || (view.size?.cols === cols && view.size.rows === rows)) return;
    view.size = { cols, rows };
    if (view.state === 'live') this.send({ t: 'pty', op: 'resize', id, cols, rows });
  }

  // The kept history can lack what a full-screen program drew only once. A change of size makes it draw everything again.
  redrawPty(id: string): void {
    const view = this.#ptyViews.get(id);
    if (view?.state !== 'live' || !view.size) return;
    this.send({ t: 'pty', op: 'resize', id, cols: view.size.cols, rows: Math.max(1, view.size.rows - 1) });
    // Sent together, the two sizes would look like no change to the program.
    setTimeout(() => {
      if (this.#ptyViews.get(id) === view && view.state === 'live') this.send({ t: 'pty', op: 'resize', id, ...view.size });
    }, PTY_REDRAW_MS);
  }

  attachPty(id: string, write: PtyView['write'], size?: PtySize, status?: PtyView['status']): () => void {
    const previous = this.#ptyViews.get(id);
    if (previous) this.#cancelPtyReplay(previous);
    const view: PtyView = { state: 'detached', write, size, status, acked: 0, pending: 0 };
    this.#ptyViews.set(id, view);
    status?.(view.state);
    this.#startNextPtyView();
    return () => {
      if (this.#ptyViews.get(id) !== view) return;
      this.#cancelPtyReplay(view);
      this.#ptyViews.delete(id);
      // A closed terminal has nothing to detach, and asking reports an error.
      if ((view.state === 'live' || view.state === 'replaying') && this.snap.ptys.some((p) => p.id === id)) this.send({ t: 'pty', op: 'detach', id });
      this.#startNextPtyView();
    };
  }

  showError(message: string): void {
    this.#set({ lastError: message });
  }

  clearError(): void {
    this.#set({ lastError: undefined });
  }
}

export const core = new CoreClient();

export function useCore(): Snapshot {
  return useSyncExternalStore(core.subscribe, () => core.snap);
}
