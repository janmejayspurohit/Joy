import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react';
import { ClipIcon, MicIcon, SendIcon } from '../icons.tsx';
import { caretRange, ComposerField, readDraft } from '../voice/ComposerField.tsx';
import { useDictation } from '../voice/dictation.ts';
import { MicWaveform } from '../voice/MicWaveform.tsx';
import { DOUBLE_SPACE_INTERVAL_MS, plainDictationKey } from '../voice/spaceKeys.ts';
import './previewFeedbackComposer.css';

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_FEEDBACK_LENGTH = 2000;
const DROP_HERE = 'Drop your picture here';
type SpaceTap = { time: number; draft: string; expected: string; caret: number };

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value?: string) => Promise<void>;
  images: File[];
  onAddImages: (files: FileList) => void;
  onRemoveImage: (image: File) => void;
  onDictationActive?: (active: boolean) => void;
  dropping: boolean;
  disabled: boolean;
  canSubmit: boolean;
};

function FeedbackImage({ image, onRemove, disabled }: { image: File; onRemove: () => void; disabled: boolean }): ReactElement {
  const [src, setSrc] = useState<string>();
  useEffect(function showImage() {
    const url = URL.createObjectURL(image);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  return <li>
    <img src={src} alt={image.name} title={image.name} />
    <button type="button" onClick={onRemove} disabled={disabled}><span aria-hidden="true">×</span><span className="sr-only">Remove {image.name}</span></button>
  </li>;
}

export function PreviewFeedbackComposer({ value, onChange, onSubmit, images, onAddImages, onRemoveImage, onDictationActive, dropping, disabled, canSubmit }: Props): ReactElement {
  const editor = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const id = useId();
  const change = useRef(onChange);
  const submit = useRef(onSubmit);
  const sentWith = useRef<'space' | 'enter'>(undefined);
  useLayoutEffect(function captureHandlers() {
    change.current = onChange;
    submit.current = onSubmit;
  }, [onChange, onSubmit]);

  const setDraft = useCallback(function changeDraft(draft: string): void {
    change.current(draft.slice(0, MAX_FEEDBACK_LENGTH));
  }, []);
  const { available, phase, status, error, waveform, getPhase, start, stop, finish } = useDictation(setDraft);
  const listening = phase === 'listening';
  const finishing = phase === 'stopping';
  const dictating = listening || finishing;

  useLayoutEffect(function publishDictationStatus() {
    if (!dictating || !onDictationActive) return undefined;
    onDictationActive(true);
    return () => onDictationActive(false);
  }, [dictating, onDictationActive]);

  const toggleMic = useCallback(function toggleMic(): void {
    const current = getPhase();
    if (current === 'listening') {
      stop();
      return;
    }
    const field = editor.current;
    if (current !== 'idle' || disabled || !field) return;
    field.focus({ preventScroll: true });
    start(readDraft(field));
  }, [disabled, getPhase, start, stop]);

  const stopAndSend = useCallback(function stopAndSend(): void {
    if (disabled) return;
    finish((spoken) => { void submit.current(spoken.slice(0, MAX_FEEDBACK_LENGTH)); });
  }, [disabled, finish]);

  useEffect(function listenForDictationShortcuts() {
    if (!available) return undefined;
    const ear = window.joyEar;
    let previous: SpaceTap | undefined;

    function resetTaps(): void { previous = undefined; }

    function shortcut(event: KeyboardEvent): void {
      const field = editor.current;
      if (!(event.target instanceof Node) || !field?.closest('dialog[open]')?.contains(event.target) ||
          event.defaultPrevented || event.isComposing) {
        resetTaps();
        return;
      }
      const current = getPhase();
      if (event.key === 'Escape' && current !== 'idle') {
        event.preventDefault();
        event.stopPropagation();
        stop();
        field.focus({ preventScroll: true });
        return;
      }
      const key = plainDictationKey(event);
      if (!key) {
        resetTaps();
        return;
      }
      if (!event.repeat) sentWith.current = undefined;
      const repeatingSend = event.repeat && sentWith.current === key;
      if (current !== 'idle' || repeatingSend) {
        event.preventDefault();
        event.stopPropagation();
        resetTaps();
        if (!event.repeat && current === 'listening') {
          sentWith.current = key;
          stopAndSend();
        }
        return;
      }
      if (key !== 'space' || disabled || event.target !== field || event.repeat) {
        resetTaps();
        return;
      }
      const draft = readDraft(field);
      const { start: first, end: last } = caretRange(field);
      const tap = previous;
      if (tap && event.timeStamp - tap.time <= DOUBLE_SPACE_INTERVAL_MS &&
          draft === tap.expected && first === last && first === tap.caret) {
        event.preventDefault();
        event.stopPropagation();
        resetTaps();
        setDraft(tap.draft);
        start(tap.draft);
        return;
      }
      previous = { time: event.timeStamp, draft, expected: `${draft.slice(0, first)} ${draft.slice(last)}`, caret: first + 1 };
    }

    const offSpace = ear?.onSpaceShortcut?.((gesture) => {
      if (!editor.current?.closest('dialog[open]')) return;
      const current = getPhase();
      if (current === 'listening') stopAndSend();
      else if (current === 'idle' && gesture === 'double-space' && !document.hidden) toggleMic();
    });
    window.addEventListener('keydown', shortcut, true);
    window.addEventListener('blur', resetTaps);
    window.addEventListener('pointerdown', resetTaps);
    return function cleanup(): void {
      offSpace?.();
      window.removeEventListener('keydown', shortcut, true);
      window.removeEventListener('blur', resetTaps);
      window.removeEventListener('pointerdown', resetTaps);
    };
  }, [available, disabled, getPhase, setDraft, start, stop, stopAndSend, toggleMic]);

  function send(): void {
    if (disabled || finishing) return;
    if (listening) {
      stopAndSend();
      return;
    }
    if (canSubmit) void onSubmit();
  }

  function composeKey(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!event.repeat) send();
  }

  const message = dropping && value ? DROP_HERE : error || status;
  const hint = listening ? 'Listening…' : 'Type your feedback, or drop or paste screenshots…';
  return (
    <form className={listening ? 'composer listening' : 'composer'} onSubmit={(event) => { event.preventDefault(); send(); }}>
      {(images.length > 0 || dropping) && <ul className="composer-images">
        {images.map((image, index) => <FeedbackImage key={index} image={image} onRemove={() => onRemoveImage(image)} disabled={disabled} />)}
        {dropping && <li className="composer-landing" aria-hidden="true" />}
      </ul>}
      <ComposerField field={editor} id={id} label="Preview feedback" value={value} onChange={setDraft}
        onKeyDown={composeKey} readOnly={disabled || dictating} maxLength={MAX_FEEDBACK_LENGTH}
        placeholder={dropping ? DROP_HERE : hint} describedBy={message ? `${id}-status` : undefined}>
        <input ref={picker} type="file" hidden multiple accept={IMAGE_TYPES.join()} onChange={({ currentTarget }) => {
          if (currentTarget.files?.length) onAddImages(currentTarget.files);
          // The same picture can be chosen again after it was removed.
          currentTarget.value = '';
        }} />
        <button type="button" disabled={disabled || finishing} title="Attach pictures" onClick={() => picker.current?.click()}>
          <ClipIcon /><span className="sr-only">Attach pictures</span>
        </button>
        {listening && <MicWaveform barsRef={waveform} />}
        {available && (
          <button type="button" onClick={toggleMic} aria-pressed={listening} disabled={disabled || finishing}
            title={listening ? 'Stop without sending' : 'Start dictation (press Space twice)'}>
            <MicIcon /><span className="sr-only">{listening ? 'Stop dictation' : 'Start dictation'}</span>
          </button>
        )}
        <button type="submit" className="primary send" disabled={disabled || finishing || (!canSubmit && !listening)}
          title={disabled ? 'Submitting…' : 'Submit'}>
          <SendIcon /><span className="sr-only">Submit</span>
        </button>
      </ComposerField>
      {message && <span id={`${id}-status`} className="composer-status" role="status">{message}</span>}
    </form>
  );
}
