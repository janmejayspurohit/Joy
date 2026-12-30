import { useLayoutEffect, useRef, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { textOffset, textPlace } from '../textPlaces.ts';
import './composerField.css';

export function readDraft(field: HTMLElement): string {
  // Chromium keeps one extra newline after a trailing line break so the caret has somewhere to sit.
  return (field.textContent ?? '').replace(/\n$/, '');
}

export function caretRange(field: HTMLElement): { start: number; end: number } {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !field.contains(selection.anchorNode)) {
    const end = readDraft(field).length;
    return { start: end, end };
  }
  const range = selection.getRangeAt(0);
  const start = textOffset(field, range.startContainer, range.startOffset);
  return { start, end: start + range.toString().length };
}

function placeCaret(field: HTMLElement, offset: number): void {
  window.getSelection()?.collapse(...textPlace(field, offset));
}

type Props = {
  field: RefObject<HTMLDivElement | null>;
  value: string;
  onChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  readOnly: boolean;
  placeholder: string;
  describedBy?: string;
  id: string;
  label: string;
  maxLength: number;
  // The buttons, at the top right.
  children: ReactNode;
};

// The box for every text that can be spoken. A textarea cannot wrap its text around the buttons, so this is an editable block.
export function ComposerField({ field, value, onChange, onKeyDown, readOnly, placeholder, describedBy, id, label, maxLength, children }: Props): ReactElement {
  const body = useRef<HTMLDivElement>(null);
  const caret = useRef<number>(undefined);

  useLayoutEffect(function showValue() {
    const node = field.current;
    if (!node || readDraft(node) === value) return;
    node.textContent = value;
    caret.current = undefined;
    if (document.activeElement === node) placeCaret(node, value.length);
    // Spoken words arrive at the end.
    body.current?.scrollTo({ top: body.current.scrollHeight });
  }, [field, value]);

  function readInput(node: HTMLDivElement): void {
    const draft = readDraft(node);
    if (draft.length <= maxLength) {
      onChange(draft);
      return;
    }
    const bounded = draft.slice(0, maxLength);
    const { start } = caretRange(node);
    node.textContent = bounded;
    placeCaret(node, Math.min(start, maxLength));
    onChange(bounded);
  }

  return (
    <div ref={body} className="composer-body">
      <div className="composer-actions">{children}</div>
      <div className="composer-slot" data-empty={!value}>
        {!value && <span className="composer-placeholder" aria-hidden="true">{placeholder}</span>}
        <div ref={field} id={id} className="composer-field" role="textbox" aria-multiline="true" aria-label={label} aria-readonly={readOnly} aria-describedby={describedBy} aria-placeholder={placeholder}
          tabIndex={0} contentEditable={readOnly ? false : 'plaintext-only'} suppressContentEditableWarning
          onInput={(event) => readInput(event.currentTarget)}
          onKeyDown={onKeyDown}
          // Focusing an editable block puts the caret at the start, unlike a textarea.
          onFocus={(event) => placeCaret(event.currentTarget, caret.current ?? value.length)}
          onBlur={(event) => { caret.current = caretRange(event.currentTarget).start; }} />
      </div>
    </div>
  );
}
