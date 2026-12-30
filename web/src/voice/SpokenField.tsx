import { useCallback, useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { MicIcon } from '../icons.tsx';
import { caretRange, ComposerField } from './ComposerField.tsx';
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
  // More buttons, after the microphone.
  children?: ReactNode;
};

// A small text box that can also be spoken into: press Space twice, or the microphone.
export function SpokenField({ value, onChange, onEnter, onEscape, label, maxLength, disabled = false, autoFocus = false, children }: Props): ReactElement {
  const field = useRef<HTMLDivElement>(null);
  const id = useId();
  const change = useRef(onChange);
  const space = useRef<{ time: number; draft: string; expected: string }>(undefined);
  useLayoutEffect(function captureHandler() { change.current = onChange; }, [onChange]);
  useEffect(function focusField() {
    if (autoFocus) field.current?.focus({ preventScroll: true });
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

  function press(event: KeyboardEvent<HTMLDivElement>): void {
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
    const { start: first, end: last } = caretRange(event.currentTarget);
    space.current = { time: event.timeStamp, draft: value, expected: `${value.slice(0, first)} ${value.slice(last)}` };
  }

  const message = error || status;
  return <div className="spoken-field" data-listening={listening ? '' : undefined}>
    <ComposerField field={field} id={id} label={label} value={value} onChange={onChange} onKeyDown={press}
      readOnly={phase !== 'idle' || disabled} maxLength={maxLength} placeholder={listening ? 'Listening…' : label}>
      {listening && <MicWaveform barsRef={waveform} />}
      {available && <button type="button" aria-pressed={listening} disabled={disabled || phase === 'stopping'} onClick={toggleMic}
        title={listening ? 'Stop dictation' : 'Start dictation (press Space twice)'}>
        <MicIcon /><span className="sr-only">{listening ? 'Stop dictation' : 'Start dictation'}</span>
      </button>}
      {children}
    </ComposerField>
    {message && <span role="status">{message}</span>}
  </div>;
}
