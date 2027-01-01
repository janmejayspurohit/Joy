import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { autoSendText } from './autoSend.ts';
import { paintMicWaveform } from './MicWaveform.tsx';
import { preserveTerminalDictation, type TerminalDictationTarget } from '../terminals/terminalDictation.ts';

export type EarLine = { id: string } & ({ type: 'text' | 'status' | 'error'; text: string; final: boolean } | { type: 'waveform'; levels: number[] });
type Phase = 'idle' | 'listening' | 'stopping';
type Deliver = (text: string) => boolean | void;
type Session = {
  id: string;
  committed: string;
  latest: string;
  visible: string;
  revealTimer?: ReturnType<typeof setTimeout>;
  revealFrame?: number;
  stopping: boolean;
  discard: boolean;
  initial: string;
  failed: boolean;
  terminal?: TerminalDictationTarget;
  detachTerminal?: () => void;
  deliver?: Deliver;
};

export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const REVEAL_INTERVAL_MS = 40;
const MAX_PREVIEW_STEPS = 6;

function cancelReveal(session: Session): void {
  clearTimeout(session.revealTimer);
  session.revealTimer = undefined;
  if (session.revealFrame !== undefined) cancelAnimationFrame(session.revealFrame);
  session.revealFrame = undefined;
}

function revealDraft(session: Session, setText: (text: string) => void, immediate: boolean): void {
  cancelReveal(session);
  if (session.discard || session.terminal) return;
  const full = session.latest;
  const shownWords = session.visible.match(/\S+/g)?.length ?? 0;
  const words = [...full.matchAll(/\S+\s*/g)].slice(shownWords);
  const steps = immediate || words.length < 3 ? 1 : Math.min(words.length, MAX_PREVIEW_STEPS);

  function reveal(step: number): void {
    const word = words[Math.ceil(words.length * step / steps) - 1];
    session.visible = step === steps || !word ? full : full.slice(0, word.index + word[0].length);
    setText(session.visible);
    session.revealTimer = step < steps ? setTimeout(() => reveal(step + 1), REVEAL_INTERVAL_MS) : undefined;
  }

  reveal(1);
}

export type Dictation = {
  available: boolean;
  phase: Phase;
  status: string;
  error: string | undefined;
  terminalTranscript: string;
  waveform: RefObject<HTMLCanvasElement | null>;
  getPhase: () => Phase;
  getTerminalTarget: () => TerminalDictationTarget | undefined;
  getDraft: (visible: string) => string;
  start: (draft: string, terminal?: TerminalDictationTarget) => void;
  stop: (discard?: boolean) => void;
  finish: (deliver: Deliver) => void;
};

export function useDictation(setText: (text: string) => void): Dictation {
  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [terminalTranscript, setTerminalTranscript] = useState('');
  const session = useRef<Session | null>(null);
  const waveform = useRef<HTMLCanvasElement>(null);

  useEffect(function listen() {
    const ear = window.joyEar;
    if (!ear) return undefined;
    const motion = window.matchMedia(REDUCED_MOTION);
    function revealPreview(current: Session, immediate: boolean): void {
      if (!current.terminal) {
        revealDraft(current, setText, immediate);
        return;
      }
      cancelReveal(current);
      if (!current.discard) setTerminalTranscript(current.latest);
    }
    function flushPreview(): void {
      const current = session.current;
      if (current && (motion.matches || document.hidden)) revealPreview(current, true);
    }
    motion.addEventListener('change', flushPreview);
    document.addEventListener('visibilitychange', flushPreview);
    const unsubscribe = ear.on(function line(event) {
      const current = session.current;
      if (!current || event.id !== current.id) return;
      if (event.type === 'waveform') {
        if (waveform.current && !current.stopping && !motion.matches && !document.hidden) {
          paintMicWaveform(waveform.current, event.levels);
        }
        return;
      }
      if (event.type === 'error') {
        current.failed = true;
        setError(`Dictation stopped: ${event.text}`);
        return;
      }
      if (event.type === 'status') {
        if (event.text === 'exited') {
          revealDraft(current, setText, true);
          current.detachTerminal?.();
          if (current.terminal) setTerminalTranscript('');
          session.current = null;
          setPhase('idle');
          setStatus('');
          if (current.terminal) {
            const spoken = autoSendText({ ...current, failed: false });
            if (!spoken) return;
            const inserted = current.failed ? current.terminal.insert(spoken) : current.deliver?.(spoken);
            if (inserted !== true) preserveTerminalDictation(spoken);
            return;
          }
          const spoken = autoSendText(current);
          if (spoken) current.deliver?.(spoken);
        } else if (!current.stopping && event.text !== 'stopped') {
          const instruction = current.terminal ? 'Listening · Esc to insert' : '';
          setStatus(event.text === 'listening' ? instruction : event.text);
        }
        return;
      }
      const spoken = event.text.trim();
      if (current.discard || !spoken) return;
      const separator = current.committed && !/\s$/.test(current.committed) ? ' ' : '';
      const transcript = current.committed + separator + spoken;
      if (event.final) current.committed = transcript;
      if (transcript === current.latest) return;
      current.latest = transcript;
      if (current.stopping || motion.matches || document.hidden) {
        revealPreview(current, true);
      } else {
        clearTimeout(current.revealTimer);
        current.revealTimer = undefined;
        current.revealFrame ??= requestAnimationFrame(() => revealPreview(current, false));
      }
    });
    return function cleanup(): void {
      unsubscribe();
      motion.removeEventListener('change', flushPreview);
      document.removeEventListener('visibilitychange', flushPreview);
      const current = session.current;
      session.current = null;
      setPhase('idle');
      setStatus('');
      if (!current) return;
      current.detachTerminal?.();
      revealDraft(current, setText, true);
      if (current.terminal) {
        const spoken = autoSendText({ ...current, failed: false });
        if (spoken) preserveTerminalDictation(spoken);
        setTerminalTranscript('');
      }
      if (!current.stopping) ear.stop(current.id);
    };
  }, [setText]);

  const stop = useCallback(function stop(discard = false): void {
    const current = session.current;
    if (!current) return;
    current.discard ||= discard;
    revealDraft(current, setText, true);
    if (current.terminal) setTerminalTranscript(current.discard ? '' : current.latest);
    if (current.stopping) return;
    current.stopping = true;
    setPhase('stopping');
    setStatus(current.terminal ? 'Finishing dictation…' : '');
    window.joyEar?.stop(current.id);
  }, [setText]);
  const start = useCallback(function start(draft: string, terminal?: TerminalDictationTarget): void {
    const ear = window.joyEar;
    if (!ear || session.current) return;
    const id = crypto.randomUUID();
    const current: Session = {
      id, committed: draft, latest: draft, visible: draft, stopping: false, discard: false, initial: draft, failed: false,
      terminal, deliver: terminal?.insert,
    };
    session.current = current;
    current.detachTerminal = terminal?.onDetach(() => {
      if (session.current === current) stop();
    });
    setError(undefined);
    // In a text box, a line that comes and goes would make the box jump.
    setStatus(terminal ? 'Starting the microphone…' : '');
    setPhase('listening');
    ear.start(id);
  }, [stop]);
  const finish = useCallback(function finish(deliver: Deliver): void {
    const current = session.current;
    // Escape can keep a terminal draft until the recognizer exits.
    if (!current || (current.stopping && !current.terminal)) return;
    current.deliver = deliver;
    stop();
  }, [stop]);
  const getPhase = useCallback(function getPhase(): Phase {
    const current = session.current;
    if (!current) return 'idle';
    return current.stopping ? 'stopping' : 'listening';
  }, []);
  const getTerminalTarget = useCallback(function getTerminalTarget(): TerminalDictationTarget | undefined {
    return session.current?.terminal;
  }, []);
  function getDraft(visible: string): string {
    return session.current && !session.current.terminal ? session.current.latest : visible;
  }
  return { available: Boolean(window.joyEar), phase, status, error, terminalTranscript, waveform, getPhase, getTerminalTarget, getDraft, start, stop, finish };
}
