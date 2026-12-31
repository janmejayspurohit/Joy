import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { core } from '../client.ts';
import { clearRecoveredDictation, getTerminalDictationTarget, readRecoveredDictation, subscribeRecoveredDictation, terminalSpaceTaps, type TerminalDictationTarget } from '../terminals/terminalDictation.ts';
import { DictationStars } from './DictationStars.tsx';
import { REDUCED_MOTION, useDictation } from './dictation.ts';
import { MicWaveform } from './MicWaveform.tsx';
import { DOUBLE_SPACE_INTERVAL_MS, plainDictationKey } from './spaceKeys.ts';

const OPEN_DIALOG = 'dialog[open], [aria-modal="true"]';

// Terminal dictation shows its transcript in the overlay, so there is no text field to update.
function noField(): void {}

const TELEPROMPTER_BANDS = [0, 1, 2, 3, 4];
const LINE_RISE_MS = 260;

function Teleprompter({ text }: { text: string }): ReactElement {
  const bands = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  useLayoutEffect(function raiseLines() {
    const copies = [...bands.current?.querySelectorAll('p') ?? []];
    const next = copies[0]?.offsetHeight ?? 0;
    const added = next - height.current;
    height.current = next;
    if (added <= 0 || window.matchMedia(REDUCED_MOTION).matches) return;
    for (const copy of copies) {
      copy.animate({ transform: [`translateY(${added}px)`, 'none'] }, { duration: LINE_RISE_MS, easing: 'ease-out' });
    }
  }, [text]);
  return (
    <div ref={bands} className="term-dictation-transcript">
      {TELEPROMPTER_BANDS.map((band) => <div key={band} aria-hidden={band > 0}><p>{text}</p></div>)}
    </div>
  );
}

function VoiceOverlay({ listening, text, transcript, waveform }: {
  listening: boolean; text: string; transcript: string; waveform: RefObject<HTMLCanvasElement | null>;
}): ReactElement {
  const [foreground, setForeground] = useState(() => !document.hidden && document.hasFocus());

  useEffect(function watchForeground() {
    if (!listening) return undefined;
    function update(): void {
      setForeground(!document.hidden && document.hasFocus());
    }
    update();
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [listening]);

  const active = listening && foreground;
  return (
    <div className="term-dictation-status" data-listening={listening ? '' : undefined} data-animate={active ? '' : undefined}>
      {active && <DictationStars />}
      <div className="term-dictation-layout">
        <Teleprompter text={transcript} />
        <div className="term-dictation-card">
          {active && <MicWaveform barsRef={waveform} />}
          <div role="status">{text}</div>
        </div>
      </div>
    </div>
  );
}

function RecoveredDictation(): ReactElement | null {
  const text = useSyncExternalStore(subscribeRecoveredDictation, readRecoveredDictation);
  const [copied, setCopied] = useState(false);
  useEffect(function reset() { setCopied(false); }, [text]);
  if (!text) return null;
  return (
    <div className="dictation-recovery">
      <label>Recovered terminal dictation
        <textarea readOnly rows={3} spellCheck={false} value={text} />
      </label>
      <div className="dictation-recovery-actions">
        <button type="button" className="tiny" onClick={() => {
          void navigator.clipboard.writeText(text).then(function done() { setCopied(true); });
        }}>{copied ? 'Copied' : 'Copy transcript'}</button>
        <button type="button" className="tiny" onClick={clearRecoveredDictation}>Dismiss</button>
      </div>
    </div>
  );
}

export function TerminalVoice({ focusedId }: { focusedId?: string }): ReactElement {
  const { available, phase, status, error, terminalTranscript, waveform, getPhase, getTerminalTarget, start, finish } = useDictation(noField);
  const startedAt = useRef(0);
  const sentWith = useRef<'space' | 'enter'>(undefined);
  const focused = useRef(focusedId);
  focused.current = focusedId;

  const begin = useCallback(function begin(target: TerminalDictationTarget): void {
    startedAt.current = performance.now();
    start('', target);
  }, [start]);
  // A third quick space belongs to the double tap that started the dictation.
  const stillTapping = useCallback(() => performance.now() - startedAt.current < DOUBLE_SPACE_INTERVAL_MS, []);

  const stopAndSend = useCallback(function stopAndSend(): void {
    const terminal = getTerminalTarget();
    if (terminal) finish((spoken) => terminal.insert(spoken, true));
  }, [finish, getTerminalTarget]);

  useEffect(function reportFailure() { if (error) core.showError(error); }, [error]);

  // Asking for the state is what starts the background key monitor.
  useEffect(function startBackgroundKeys() { void window.joyEar?.spaceState?.().catch(() => undefined); }, []);

  useEffect(function voiceKeys() {
    if (!available) return undefined;
    const taps = terminalSpaceTaps(begin);
    function onKey(event: KeyboardEvent): void {
      const key = plainDictationKey(event);
      if (!key || document.querySelector(OPEN_DIALOG)) {
        taps.reset();
        return;
      }
      const target = getTerminalDictationTarget(event.target);
      const dictatingTo = getTerminalTarget();
      // The key that sent the words can still be held when the terminal accepts input again.
      if (!event.repeat) sentWith.current = undefined;
      const repeatingSend = event.repeat && sentWith.current === key;
      if (repeatingSend || (dictatingTo && (target || event.target === dictatingTo.element || event.target === document.body))) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && getPhase() === 'listening' && !(key === 'space' && stillTapping())) {
          sentWith.current = key;
          stopAndSend();
        }
        return;
      }
      if (key === 'space' && target && getPhase() === 'idle') taps.handle(event, target);
      else taps.reset();
    }
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', taps.reset);
    window.addEventListener('pointerdown', taps.reset, true);
    document.addEventListener('focusin', taps.reset);
    return function cleanup(): void {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', taps.reset);
      window.removeEventListener('pointerdown', taps.reset, true);
      document.removeEventListener('focusin', taps.reset);
    };
  }, [available, begin, getPhase, getTerminalTarget, stillTapping, stopAndSend]);

  useEffect(function backgroundKeys() {
    return window.joyEar?.onSpaceShortcut?.(function gesture(press) {
      const current = getPhase();
      if (current === 'listening' && !stillTapping()) stopAndSend();
      if (current !== 'idle' || press !== 'double-space') return;
      // Without a terminal in sight, what is said goes to a file instead.
      if (document.hidden) {
        window.joyEar?.record?.();
        return;
      }
      if (document.querySelector(OPEN_DIALOG)) return;
      const pane = focused.current && document.querySelector(`.term-pane[data-pane-id="${CSS.escape(focused.current)}"]`);
      const target = pane ? getTerminalDictationTarget(pane.querySelector('.xterm-helper-textarea')) : undefined;
      if (target) begin(target);
      else window.joyEar?.record?.();
    });
  }, [begin, getPhase, stillTapping, stopAndSend]);

  useEffect(function escapeKey() {
    function onKey(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing || document.querySelector(OPEN_DIALOG)) return;
      const terminal = getTerminalTarget();
      if (!terminal || (event.target instanceof Element && event.target.closest('.app-controls'))) return;
      event.preventDefault();
      event.stopPropagation();
      finish(terminal.insert);
      terminal.element.focus({ preventScroll: true });
    }
    window.addEventListener('keydown', onKey, true);
    return function cleanup(): void { window.removeEventListener('keydown', onKey, true); };
  }, [finish, getTerminalTarget]);

  const pane = getTerminalTarget()?.element.closest('.term-pane');
  return <>
    {pane?.isConnected && createPortal(
      <VoiceOverlay listening={phase === 'listening'} text={error || status} transcript={terminalTranscript} waveform={waveform} />,
      pane,
    )}
    <RecoveredDictation />
  </>;
}
