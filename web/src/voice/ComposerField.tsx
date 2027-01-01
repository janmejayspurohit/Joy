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

const MAX_PASSES = 5;

// The buttons keep their place in the text at the line that is on top now, so that line always wraps beside them.
function wrapBesideButtons(body: HTMLElement, spacer: HTMLElement, field: HTMLElement): void {
  const line = parseFloat(getComputedStyle(body).lineHeight);
  const above = Math.round(body.scrollTop / line) * line;
  spacer.style.blockSize = `${above}px`;
  // The new wrapping can need one line less. Without this, the box would scroll back and wrap again.
  field.style.minBlockSize = above ? `${above + Math.floor(body.clientHeight / line) * line}px` : '';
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
  const spacer = useRef<HTMLDivElement>(null);
  const caret = useRef<number>(undefined);

  useLayoutEffect(function showValue() {
    const node = field.current;
    if (!node || readDraft(node) === value) return;
    node.textContent = value;
    caret.current = undefined;
    if (document.activeElement === node) placeCaret(node, value.length);
  }, [field, value]);

  function wrap(): void {
    if (body.current && spacer.current && field.current) wrapBesideButtons(body.current, spacer.current, field.current);
  }

  // Dictation changes the width of the buttons, and its words arrive at the end.
  useLayoutEffect(function followText() {
    const box = body.current;
    const node = field.current;
    if (!box || !node) return;
    node.style.minBlockSize = '';
    if (caretRange(node).end < value.length) { wrap(); return; }
    // Each new wrapping can add a line below.
    for (let pass = 0; pass < MAX_PASSES; pass += 1) {
      box.scrollTop = box.scrollHeight;
      wrap();
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 1) return;
    }
  }, [field, readOnly, value]);

  // Never rests on half a line.
  function settle(): void {
    const box = body.current;
    const above = spacer.current?.offsetHeight ?? 0;
    if (box && Math.abs(box.scrollTop - above) > 1) box.scrollTo({ top: above, behavior: 'smooth' });
  }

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
    <div ref={body} className="composer-body" onScroll={wrap} onScrollEnd={settle}>
      <div ref={spacer} className="composer-spacer" />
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
