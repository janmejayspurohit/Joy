import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type PointerEvent, type ReactElement } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { core, type PtyReplayStatus, type TerminalColors } from '../client.ts';
import { xtermTheme } from '../terminalColors.ts';
import { matchTrackpadInPrograms, smoothScroll } from './smoothScroll.ts';
import { installTerminalShortcuts } from './shortcuts.ts';
import { droppedFilePastes, outgoingFiles } from './fileDrop.ts';
import { TerminalSearch } from './TerminalSearch.tsx';
import { registerTerminalDictationTarget } from './terminalDictation.ts';
import { installProgramCopy, installTerminalSelectionCopy } from './terminalSelection.ts';
import { terminalBufferOptions, typefaceOptions } from './terminalSizing.ts';
import { existingFiles, openFile, openUrl } from '../links.ts';
import { loadTerminalFont, type Typeface } from '../fonts.ts';
import { terminalLinkHandler, terminalLinkProvider, type LinkActions } from './terminalLinks.ts';

const replayMessage: Record<Exclude<PtyReplayStatus, 'live'>, string> = {
  detached: 'Connecting terminal…',
  replaying: 'Restoring terminal output…',
  unavailable: 'Terminal output did not reconnect.',
};

const SENDING = 'Sending to the Studio…';
const NOT_SENT = 'Could not send the file to the Studio';

function isEditable(element: Element | null): boolean {
  return element instanceof HTMLElement && (element.isContentEditable || element.matches('input, textarea, select'));
}

export function TermView({ id, typeface, colors, focused, listUnavailable }: { id: string; typeface: Typeface; colors: TerminalColors; focused: boolean; listUnavailable?: boolean }): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | undefined>(undefined);
  const refit = useRef<() => void>(undefined);
  const [connection, setConnection] = useState<PtyReplayStatus>('detached');
  const [transfer, setTransfer] = useState<typeof SENDING | typeof NOT_SENT>();
  useEffect(function mount() {
    if (!host.current) return undefined;
    const pane = host.current;
    const links: LinkActions = {
      find: (paths) => existingFiles(core.snap.ptys.find((pty) => pty.id === id)?.cwd ?? '', paths),
      openUrl, openFile, hint: (text) => { pane.title = text; },
    };
    const t = new Terminal({ ...terminalBufferOptions, linkHandler: terminalLinkHandler(links), cursorBlink: false, theme: xtermTheme(colors), allowProposedApi: true, ...typefaceOptions(typeface) });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host.current);
    const stopSmoothScroll = smoothScroll(t);
    matchTrackpadInPrograms(t);
    installTerminalShortcuts(t);
    t.registerLinkProvider(terminalLinkProvider(t, links));
    const stopSelectionCopy = installTerminalSelectionCopy(t);
    term.current = t;
    function fitPane(): void {
      try { fit.fit(); }
      catch { t.refresh(0, t.rows - 1); }
    }

    fitPane();
    let connection: PtyReplayStatus = 'detached';
    let parsingReplay = false;
    installProgramCopy(t, () => parsingReplay);
    function updateConnection(next: PtyReplayStatus): void {
      connection = next;
      setConnection(next === 'live' && parsingReplay ? 'replaying' : next);
    }
    const detach = core.attachPty(id, (chunk, replay, parsed) => {
      if (!replay) {
        t.write(chunk, parsed);
        return;
      }
      parsingReplay = true;
      setConnection('replaying');
      // Cancel an unfinished escape sequence before replaying the saved output.
      t.write(`\x18\x1bc${chunk}`, function replayed(): void {
        parsingReplay = false;
        if (term.current === t) setConnection(connection);
        parsed();
        if (t.buffer.active.type === 'alternate') core.redrawPty(id);
      });
    }, { cols: t.cols, rows: t.rows }, updateConnection);
    t.onData((data) => {
      if (!parsingReplay && core.acceptsPtyInput(id)) core.send({ t: 'pty', op: 'write', id, data });
    });
    const unregisterDictation = registerTerminalDictationTarget(t, function isAlive(): boolean {
      return !parsingReplay && core.acceptsPtyInput(id) && core.snap.ptys.some((pty) => pty.id === id && pty.exit === undefined);
    });

    function resize(): void {
      fitPane();
      core.resizePty(id, t.cols, t.rows);
    }

    refit.current = resize;
    const ro = new ResizeObserver(resize);
    ro.observe(host.current);
    return function unmount() {
      ro.disconnect();
      refit.current = undefined;
      term.current = undefined;
      unregisterDictation();
      detach();
      stopSmoothScroll();
      stopSelectionCopy();
      t.dispose();
    };
  }, [id]);
  useEffect(function retype() {
    const t = term.current;
    let canceled = false;
    function apply(): void {
      if (canceled || !t || term.current !== t) return;
      Object.assign(t.options, typefaceOptions(typeface));
      refit.current?.();
    }
    void loadTerminalFont(typeface).then(apply);
    return function cancel(): void { canceled = true; };
  }, [id, typeface]);
  useEffect(function clearFailure() {
    if (transfer !== NOT_SENT) return undefined;
    const timer = setTimeout(() => setTransfer(undefined), 4000);
    return function cancel(): void { clearTimeout(timer); };
  }, [transfer]);
  useEffect(function takeFocus() { if (focused) term.current?.focus(); }, [focused]);
  useEffect(function retheme() { if (term.current) term.current.options.theme = xtermTheme(colors); }, [colors]);

  function hoverTerminal(event: PointerEvent<HTMLDivElement>): void {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const active = event.currentTarget.ownerDocument.activeElement;
    if (isEditable(active) && event.currentTarget.closest('.term-pane')?.contains(active)) return;
    term.current?.textarea?.focus({ preventScroll: true });
  }

  function dragFiles(event: DragEvent<HTMLDivElement>): void {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  // A pane connected to the Studio gets a copy of the files there; any other pane uses the files on this Mac.
  async function giveFiles(terminal: Terminal, files: File[], elsewhere: () => void): Promise<void> {
    const joy = window.joy;
    if (!joy?.pathForDroppedFile || !joy.sendToStudio || !await joy.isOnStudio?.(id)) { elsewhere(); return; }
    setTransfer(SENDING);
    try {
      const paths = await joy.sendToStudio(await outgoingFiles(files, joy.pathForDroppedFile)) ?? [];
      setTransfer(undefined);
      if (term.current === terminal) droppedFilePastes(paths).forEach((paste) => terminal.paste(paste));
    } catch {
      setTransfer(NOT_SENT);
    }
  }

  function pasteFiles(event: ClipboardEvent<HTMLDivElement>): void {
    const terminal = term.current;
    const files = Array.from(event.clipboardData.files);
    const text = event.clipboardData.getData('text/plain');
    // Copied text can bring a picture of itself; a copied file brings its name as text.
    if (!terminal || !files.length || (text && !files.some((file) => window.joy?.pathForDroppedFile?.(file)))) return;
    event.preventDefault();
    event.stopPropagation();
    void giveFiles(terminal, files, () => terminal.paste(text));
  }

  function dropFiles(event: DragEvent<HTMLDivElement>): void {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    const terminal = term.current;
    const filePath = window.joy?.pathForDroppedFile;
    if (!terminal || !filePath) return;
    const files = Array.from(event.dataTransfer.files);
    const pastes = droppedFilePastes(files.map((file) => filePath(file)));
    terminal.focus();
    void giveFiles(terminal, files, () => pastes.forEach((paste) => terminal.paste(paste)));
  }

  const status = connection === 'detached' && listUnavailable ? 'unavailable' : connection;
  return <>
    <TerminalSearch terminal={term} focused={focused} />
    <div className="term-host" ref={host} onPointerEnter={hoverTerminal} onPointerMove={hoverTerminal} onDragOver={dragFiles} onDrop={dropFiles} onPasteCapture={pasteFiles} />
    {status === 'live' && transfer && <div className="term-reconnect"><span role="status">{transfer}</span></div>}
    {status !== 'live' && (
      <div className="term-reconnect" data-pending={status !== 'unavailable' ? '' : undefined}>
        <span role="status">{replayMessage[status]}</span>
        {status === 'unavailable' && <button type="button" className="tiny" onClick={() => {
          core.retryPty(id);
          term.current?.focus();
        }}>Retry</button>}
      </div>
    )}
  </>;
}
