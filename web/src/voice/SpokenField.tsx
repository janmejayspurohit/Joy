import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactElement } from 'react';
import { MicIcon } from '../icons.tsx';
import { useDictation } from './dictation.ts';
import { MicWaveform } from './MicWaveform.tsx';
import { DOUBLE_SPACE_INTERVAL_MS, plainDictationKey } from './spaceKeys.ts';
import './spokenField.css';

type Props = {
  value: string;
  onChange: (value: string) => void;
  // Enter, or the key that ends dictation. The value on screen may lag behind the words.
  onEnter: (value: string) => void;
  onEscape?: () => void;
  label: string;
  maxLength: number;
  disabled?: boolean;
  autoFocus?: boolean;
};

// A small text box that can also be spoken into: press Space twice, or the microphone.
export function SpokenField({ value, onChange, onEnter, onEscape, label, maxLength, disabled = false, autoFocus = false }: Props): ReactElement {
  const field = useRef<HTMLTextAreaElement>(null);
  const change = useRef(onChange);
  const space = useRef<{ time: number; draft: string; expected: string }>(undefined);
  useLayoutEffect(function captureHandler() { change.current = onChange; }, [onChange]);
  useEffect(function focusField() {
    if (!autoFocus) return;
    field.current?.focus({ preventScroll: true });
    field.current?.setSelectionRange(field.current.value.length, field.current.value.length);
  }, [autoFocus]);
  const setDraft = useCallback((draft: string): void => change.current(draft.slice(0, maxLength)), [maxLength]);
  const { available, phase, status, error, waveform, start, stop, finish } = useDictation(setDraft);
  const listening = phase === 'listening';

  function toggleMic(): void {
    if (listening) stop();
    else if (phase === 'idle') {
      field.current?.focus({ preventScroll: true });
      start(value);
    }
  }

  function press(event: KeyboardEvent<HTMLTextAreaElement>): void {
    const tap = space.current;
    space.current = undefined;
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && (phase !== 'idle' || onEscape)) {
      event.preventDefault();
      if (phase === 'idle') onEscape?.();
      else stop();
      return;
    }
    const key = plainDictationKey(event.nativeEvent);
    if (!key) return;
    if (phase !== 'idle') {
      event.preventDefault();
      if (!event.repeat) finish((spoken) => onEnter(spoken.slice(0, maxLength)));
      return;
    }
    if (key === 'enter') {
      event.preventDefault();
      if (!event.repeat) onEnter(value);
      return;
    }
    if (!available || event.repeat) return;
    if (tap && value === tap.expected && event.timeStamp - tap.time <= DOUBLE_SPACE_INTERVAL_MS) {
      event.preventDefault();
      setDraft(tap.draft);
      start(tap.draft);
      return;
    }
    const { selectionStart, selectionEnd } = event.currentTarget;
    space.current = { time: event.timeStamp, draft: value, expected: `${value.slice(0, selectionStart)} ${value.slice(selectionEnd)}` };
  }

  const message = error || status;
  return <div className="spoken-field" data-listening={listening ? '' : undefined}>
    <textarea ref={field} rows={1} aria-label={label} placeholder={listening ? 'Listening…' : label} value={value} maxLength={maxLength}
      readOnly={phase !== 'idle' || disabled} onChange={(event) => onChange(event.target.value)} onKeyDown={press} />
    {listening && <MicWaveform barsRef={waveform} />}
    {available && <button type="button" aria-pressed={listening} disabled={disabled || phase === 'stopping'} onClick={toggleMic}
      title={listening ? 'Stop dictation' : 'Start dictation (press Space twice)'}>
      <MicIcon /><span className="sr-only">{listening ? 'Stop dictation' : 'Start dictation'}</span>
    </button>}
    {message && <span role="status">{message}</span>}
  </div>;
}
