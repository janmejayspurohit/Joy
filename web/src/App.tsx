import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactElement } from 'react';
import { isPlan } from '../../core/previewLimits.ts';
import { unseenReleases } from '../../core/releases.ts';
import type { PreviewGallery as PreviewGalleryData } from '../../core/preview.ts';
import { core, useCore, type PtyInfo } from './client.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { terminalTypeface } from './fonts.ts';
import type { SettingsTab } from './settings/Settings.tsx';
import type { PlanReview } from './plan/planComments.ts';
import type { PreviewDraft } from './preview/PreviewGallery.tsx';
import { PreviewHistory } from './preview/PreviewHistory.tsx';
import { Sidebar } from './Sidebar.tsx';
import { forgetMenuBar, paintMenuBar } from './stats/menuBar.ts';
import { readPanes } from './terminals/paneNames.ts';
import { Terminals } from './terminals/Terminals.tsx';
import { focusTerminal, openTerminal, requestTerminalOpen, splitTerminal } from './terminals/terminalCommands.ts';
import { lostTerminals, readTerminalWorkspace, terminalStartupPlan, type SavedTerminal } from './terminals/terminalSession.ts';
import { chosenScheme, terminalColors } from './terminalColors.ts';
import { applyTheme, resolveTheme } from './themes.ts';
import { useUpdateState } from './updates.ts';
import { useRestart } from './updating/useRestart.ts';
import type { News } from './updating/WhatsNew.tsx';
import { afterDictation } from './voice/afterDictation.ts';
import { useConditions } from './weather/WeatherBar.tsx';

const TERMINAL_RESTORE_SETTLE_MS = 3000;
const WhatsNew = lazy(() => import('./updating/WhatsNew.tsx').then(({ WhatsNew }) => ({ default: WhatsNew })));
const PreviewGallery = lazy(() => import('./preview/PreviewGallery.tsx').then(({ PreviewGallery }) => ({ default: PreviewGallery })));
const PlanPanel = lazy(() => import('./plan/PlanPanel.tsx').then(({ PlanPanel }) => ({ default: PlanPanel })));

function previewMediaUrl(id: string): string { return core.previewMediaUrl(id); }

function preventFileNavigation(event: DragEvent): void {
  if (event.defaultPrevented || !event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'none';
}

export function App(): ReactElement {
  const snap = useCore();
  const [previewListOpen, setPreviewListOpen] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<string>();
  const [planTarget, setPlanTarget] = useState<string>();
  const planFromList = useRef<string>(undefined);
  const previewDrafts = useRef(new Map<string, PreviewDraft>());
  const planReviews = useRef(new Map<string, PlanReview>());
  const handledPreviewNotice = useRef<string>(undefined);
  const [SettingsDialog, setSettingsDialog] = useState<typeof import('./settings/Settings.tsx').Settings>();
  const [settingsTab, setSettingsTab] = useState<SettingsTab>();
  const showSettings = Boolean(SettingsDialog);
  const [nativeFull, setNativeFull] = useState(false);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [restoringWorkspace, setRestoringWorkspace] = useState(false);
  const [savedWorkspace] = useState(() => readTerminalWorkspace(localStorage));
  const startedWorkspace = useRef(false);
  const pendingTerminals = useRef(new Map<string, SavedTerminal>());
  const liveTerminalIds = useRef(new Set<string>());
  const restoreFocus = useRef(savedWorkspace.focusedId);
  const [systemDark, setSystemDark] = useState(window.matchMedia('(prefers-color-scheme: dark)').matches);
  const conditions = useConditions();
  const s = snap.settings;
  const theme = useMemo(() => resolveTheme(s?.mode ?? 'system', s?.theme ?? 'graphite', s?.accent ?? 'electric'), [s?.mode, s?.theme, s?.accent, systemDark]);
  const cwd = snap.home;

  useEffect(function connect() { core.connect(); }, []);
  useEffect(function openAfterDictation() {
    const notice = snap.previewNotice;
    if (!notice || notice === handledPreviewNotice.current) return undefined;
    return afterDictation(function open() {
      handledPreviewNotice.current = notice;
      const opened = snap.previews.find(({ files }) => files[0].id === notice);
      if (!opened) return;
      const plan = isPlan(opened.files);
      // The list already shows it as new.
      if (previewListOpen && !plan) return;
      const setTarget = plan ? setPlanTarget : setPreviewTarget;
      setTarget((current) => snap.previews.some(({ id }) => id === current) ? current : opened.id);
    });
  }, [snap.previewNotice, snap.previews, previewListOpen]);
  useEffect(function prunePreviewDrafts() {
    [previewDrafts.current, planReviews.current].forEach((drafts) => {
      [...drafts.keys()].filter((id) => !snap.previews.some((preview) => preview.id === id)).forEach((id) => drafts.delete(id));
    });
  }, [snap.previews]);
  useEffect(function watchNativeFullScreen() { return window.joy?.onFullScreen?.(setNativeFull); }, []);
  useEffect(function watchScheme() {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = (): void => setSystemDark(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  const typeface = useMemo(() => terminalTypeface(s?.terminalFont, s?.terminalFontSize, s?.terminalFontWeight), [s?.terminalFont, s?.terminalFontSize, s?.terminalFontWeight]);
  const colors = useMemo(() => terminalColors(theme, s?.terminalColors, s?.customTerminalColors), [theme, s?.terminalColors, s?.customTerminalColors]);
  // Graphs read these colours when they first draw, in an effect that runs before this component's own.
  useLayoutEffect(function paint() { applyTheme(theme); }, [theme]);
  useEffect(function paintTerminals() {
    document.documentElement.style.setProperty('--terminal', colors.background);
    document.documentElement.style.setProperty('--terminal-ink', colors.foreground);
    document.documentElement.toggleAttribute('data-selection-edge', !chosenScheme(s?.terminalColors, s?.customTerminalColors));
  }, [colors]);
  const icon = snap.settings?.icon;
  const numbers = s?.menuBarStats;
  const graphs = s?.terminalGraphs;
  const alert = s?.pressureAlert;
  const clipboard = s && (s.clipboardHistory ? s.clipboardSize : 0);
  useEffect(function chooseStats() { if (numbers !== undefined && graphs !== undefined && alert !== undefined && clipboard !== undefined) window.joyStats?.choose({ numbers, graphs, alert, clipboard }); }, [numbers, graphs, alert, clipboard]);
  useEffect(function paintStats() {
    if (!numbers) { forgetMenuBar(); return undefined; }
    return window.joyStats?.onNumbers((next) => void paintMenuBar(next).then((picture) => { if (picture) window.joyStats?.show(picture); }));
  }, [numbers]);
  const city = s?.city;
  useEffect(function placeWeather() { if (city !== undefined) window.joy?.setCity?.(city); }, [city]);
  const microphone = s?.microphone;
  useEffect(function hearFrom() { if (microphone !== undefined) window.joyEar?.setMicrophone?.(microphone?.id ?? null); }, [microphone]);
  const recordingsFolder = s?.recordingsFolder;
  useEffect(function recordInto() { if (recordingsFolder !== undefined) window.joyEar?.setRecordingsFolder?.(recordingsFolder); }, [recordingsFolder]);
  useEffect(function showIcon() { if (icon) window.joy?.setIcon?.(icon); }, [icon]);

  const finishRestore = useCallback(function finishRestore(): void {
    const wanted = restoreFocus.current;
    if (wanted && core.snap.ptys.some(pty => pty.id === wanted)) focusTerminal(wanted);
    setRestoringWorkspace(false);
    setWorkspaceReady(true);
  }, []);

  const restoreWorkspace = useCallback(function restoreWorkspace(saved: ReturnType<typeof readTerminalWorkspace>): void {
    restoreFocus.current = saved.focusedId;
    setRestoringWorkspace(true);
    saved.terminals.forEach((terminal) => pendingTerminals.current.set(terminal.id, terminal));
    pendingTerminals.current.forEach(requestTerminalOpen);
  }, []);

  const isRestoringTerminal = useCallback(function isRestoringTerminal(id: string): boolean {
    return pendingTerminals.current.has(id);
  }, []);

  useEffect(function watchRestore() {
    const pending = pendingTerminals.current;

    function receiveList(terms: readonly PtyInfo[] | undefined): void {
      if (!terms) return;
      const previous = liveTerminalIds.current;
      liveTerminalIds.current = new Set(terms.filter(({ exit }) => exit === undefined).map(({ id }) => id));
      if (!startedWorkspace.current) return;
      if (previous.size && !terms.length) {
        const saved = readTerminalWorkspace(localStorage);
        const terminals = lostTerminals(saved, previous);
        if (terminals.length) { restoreWorkspace({ ...saved, terminals }); return; }
      }
      if (!pending.size) return;
      terms.forEach(({ id }) => pending.delete(id));
      if (pending.size) pending.forEach(requestTerminalOpen);
      else finishRestore();
    }

    function receiveOpen(term: PtyInfo | undefined): void {
      if (!term) return;
      const { id, exit } = term;
      if (exit === undefined) liveTerminalIds.current.add(id);
      if (!pending.has(id)) return;
      // Leave the pending ID visible to the pane focus listener during this event.
      queueMicrotask(() => { if (pending.delete(id) && !pending.size) finishRestore(); });
    }

    function retryOpen(id: string | undefined): void {
      if (!id) return;
      const terminal = pending.get(id);
      if (!terminal) return;
      if (snap.home && terminal.cwd !== snap.home) {
        const fallback = { id, cwd: snap.home };
        pending.set(id, fallback);
        core.clearError();
        requestTerminalOpen(fallback);
        return;
      }
      pending.delete(id);
      if (!pending.size) finishRestore();
    }

    return core.onPty((message) => {
      switch (message.ev) {
      case 'list': receiveList(message.terms); break;
      case 'opened': receiveOpen(message.term); break;
      case 'closed':
      case 'exit': if (message.id) liveTerminalIds.current.delete(message.id); break;
      case 'error': retryOpen(message.id); break;
      }
    });
  }, [finishRestore, restoreWorkspace, snap.home]);

  useEffect(function settleRestore(): (() => void) | undefined {
    if (!restoringWorkspace) return undefined;
    const timer = window.setTimeout(() => {
      pendingTerminals.current.clear();
      finishRestore();
    }, TERMINAL_RESTORE_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [finishRestore, restoringWorkspace]);

  useEffect(function startWorkspace() {
    const pending = pendingTerminals.current;
    if (startedWorkspace.current) return;
    const plan = terminalStartupPlan(snap, savedWorkspace);
    if (!plan) return;
    startedWorkspace.current = true;
    snap.ptys.forEach(({ id, exit }) => {
      if (exit === undefined) liveTerminalIds.current.add(id);
    });
    if (plan.kind === 'restore') {
      restoreWorkspace({ terminals: plan.terminals, focusedId: savedWorkspace.focusedId });
      return;
    }
    if (plan.kind === 'default') {
      const id = openTerminal(cwd);
      pending.set(id, { id, cwd });
      setRestoringWorkspace(true);
      return;
    }
    if (plan.kind === 'reuse' && plan.focusedId) focusTerminal(plan.focusedId);
    setWorkspaceReady(true);
  }, [restoreWorkspace, savedWorkspace, snap.connected, snap.ptyListReady, snap.ptys, cwd]);

  useEffect(function workspaceKeys() {
    function onKey(e: KeyboardEvent): void {
      if (e.defaultPrevented || e.isComposing || !e.metaKey || e.ctrlKey || e.altKey || showSettings) return;
      const key = e.key.toLowerCase();
      if (key !== 'e' && key !== 'd') return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && snap.connected) splitTerminal(e.shiftKey ? 'column' : 'row', snap.ptys, cwd);
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [snap.connected, snap.ptys, cwd, showSettings]);

  async function openSettings(tab?: SettingsTab): Promise<void> {
    try {
      const { Settings } = await import('./settings/Settings.tsx');
      setSettingsTab(tab);
      setSettingsDialog(() => Settings);
    } catch (error: unknown) {
      console.warn('Joy could not open settings', error);
    }
  }

  const update = useUpdateState();
  const version = update?.version;
  const [news, setNews] = useState<News>();
  useEffect(() => window.joyUpdates?.onOpen(() => void openSettings('updates')), []);

  const nativeWindow = Boolean(window.joy) && !nativeFull;
  const visiblePreview = snap.previews.find(preview => preview.id === previewTarget);
  const visiblePlan = snap.previews.find(({ id }) => id === planTarget);
  const looking = previewTarget ? visiblePreview : visiblePlan;
  const unseenPreview = looking && !looking.seen ? looking.files[0].id : undefined;
  const lookingAt = looking?.id;
  useEffect(function markSeen() { if (unseenPreview) core.send({ t: 'preview.seen', id: lookingAt }); }, [unseenPreview, lookingAt]);
  const reading = Boolean(looking) || previewListOpen || Boolean(news?.open);
  // An answer that is being written comes first. The update waits for it.
  const finishesUpdate = Boolean(!reading && update?.asked && ['ready', 'installing'].includes(update.status));
  const leaving = useRestart(finishesUpdate, s?.icon);
  const shownUpdate = update && { ...update, leaving };
  const free = workspaceReady && !reading && !showSettings && !finishesUpdate;
  useEffect(function showNewsOnce() {
    if (!free || !s || !version || s.seenVersion === version) return undefined;
    return afterDictation(function show() {
      const releases = unseenReleases(version, s.seenVersion);
      if (releases.length && !s.hideWhatsNew) setNews({ version, from: s.seenVersion ?? undefined, releases, open: false });
      core.send({ t: 'settings.update', patch: { seenVersion: version } });
    });
  }, [free, s, version]);
  const panes = previewListOpen || visiblePreview || visiblePlan ? readPanes(snap.ptys, snap.home) : undefined;

  function askingPane(preview: PreviewGalleryData): string | undefined {
    const pane = preview.terminal ? panes?.names.get(preview.terminal) : undefined;
    return pane && `${snap.ptys.length > 1 ? `Pane ${pane.number}` : 'this chat'} · ${pane.folder}`;
  }

  function openFromList(id: string): void {
    const plan = snap.previews.some((preview) => preview.id === id && isPlan(preview.files));
    if (!plan) { setPreviewTarget(id); return; }
    // A plan sits beside the chat, so the list makes room until the plan closes.
    planFromList.current = id;
    setPlanTarget(id);
    setPreviewListOpen(false);
  }

  function closePlan(): void {
    setPlanTarget(undefined);
    if (planFromList.current === planTarget) setPreviewListOpen(true);
    planFromList.current = undefined;
  }

  return (
    <div className="app" data-native-window={nativeWindow ? '' : undefined} onDragOver={preventFileNavigation} onDrop={preventFileNavigation}>
      {nativeWindow && <div className="window-grip" aria-hidden="true" />}
      {snap.lastError && <ErrorBanner key={snap.lastError} message={snap.lastError} />}
      <main className="main" data-hide-sidebar={s?.hideSidebar ? '' : undefined}>
        <Terminals ptys={snap.ptys} workspaceReady={workspaceReady} restoring={restoringWorkspace} isRestoringTerminal={isRestoringTerminal} listReady={snap.ptyListReady} listUnavailable={snap.ptyListUnavailable} typeface={typeface} colors={colors} cwd={cwd} graphs={Boolean(graphs)} />
        <Sidebar connected={snap.connected} conditions={conditions} showSky={Boolean(s?.sky)} light={!theme.dark}
          freshPreviews={snap.previews.filter(({ seen }) => !seen).length} answerOnItsWay={snap.previews.some(({ onItsWay }) => onItsWay)} openPreviews={() => setPreviewListOpen(true)}
          settingsReady={Boolean(s) && snap.connected} openSettings={openSettings} update={shownUpdate} icon={s?.icon} />
        {visiblePlan && <Suspense fallback={null}>
          <PlanPanel key={visiblePlan.id} plan={visiblePlan} from={askingPane(visiblePlan) ?? 'this chat'} reviews={planReviews.current} mediaUrl={previewMediaUrl}
            onSubmit={async (fileIds, feedback) => {
              await core.confirmPreview(visiblePlan.id, { fileIds, feedback, images: [], comments: [] });
              planFromList.current = undefined;
            }} onClose={closePlan} />
        </Suspense>}
      </main>
      {SettingsDialog && s && <SettingsDialog settings={s} theme={theme} update={shownUpdate} initialTab={settingsTab} showNews={() => version && setNews({ version, releases: unseenReleases(version, null), open: true })} onClose={() => setSettingsDialog(undefined)} />}
      {news && s && <Suspense fallback={null}><WhatsNew news={news} icon={s.icon} onOpen={() => setNews({ ...news, open: true })} onClose={() => setNews(undefined)} /></Suspense>}
      {visiblePreview && <Suspense fallback={null}>
        <PreviewGallery preview={visiblePreview} from={askingPane(visiblePreview)} mediaUrl={previewMediaUrl} initialDraft={previewDrafts.current.get(visiblePreview.id)}
          onClose={(draft, answered) => {
            previewDrafts.current.set(visiblePreview.id, draft);
            setPreviewTarget(undefined);
            if (answered) setPreviewListOpen(false);
          }}
          onConfirm={(reply) => core.confirmPreview(visiblePreview.id, reply)} />
      </Suspense>}
      {/* After the preview, so that both closing at once ends with the focus back in the terminal. */}
      {previewListOpen && panes && (
        <PreviewHistory previews={snap.previews} panes={panes} mediaUrl={previewMediaUrl} onOpen={openFromList} onClose={() => setPreviewListOpen(false)} />
      )}
    </div>
  );
}
