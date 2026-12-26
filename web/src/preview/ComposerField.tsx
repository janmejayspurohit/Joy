import { useLayoutEffect, useRef, type KeyboardEvent, type ReactElement, type RefObject } from 'react';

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
  const before = document.createRange();
  before.selectNodeContents(field);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  return { start, end: start + range.toString().length };
}

function placeCaret(field: HTMLElement, offset: number): void {
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  let left = offset;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) {
      window.getSelection()?.collapse(node, left);
      return;
    }
    left -= length;
  }
  window.getSelection()?.collapse(field, field.childNodes.length);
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
};

// A textarea cannot wrap its text around the composer buttons, so this is an editable block.
export function ComposerField({ field, value, onChange, onKeyDown, readOnly, placeholder, describedBy, id, label, maxLength }: Props): ReactElement {
  const caret = useRef<number>(undefined);

  useLayoutEffect(function showValue() {
    const node = field.current;
    if (!node || readDraft(node) === value) return;
    node.textContent = value;
    caret.current = undefined;
    if (document.activeElement === node) placeCaret(node, value.length);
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
  );
}
