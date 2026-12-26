import type { IBufferRange, Terminal } from '@xterm/xterm';

export function copyTerminalText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(function unavailable() { return undefined; });
}

function sameRange(before: IBufferRange | undefined, after: IBufferRange): boolean {
  if (!before) return false;
  return before.start.x === after.start.x && before.start.y === after.start.y &&
    before.end.x === after.end.x && before.end.y === after.end.y;
}

export function installTerminalSelectionCopy(
  terminal: Pick<Terminal, 'element' | 'getSelection' | 'getSelectionPosition'>,
  copy = copyTerminalText,
): () => void {
  const screen = terminal.element?.querySelector<HTMLElement>('.xterm-screen');
  if (!screen) return () => undefined;
  const doc = screen.ownerDocument;
  let gesture: { before: IBufferRange | undefined } | undefined;

  function begin(event: MouseEvent): void {
    if (event.button === 0) gesture = { before: terminal.getSelectionPosition() };
  }

  function reset(): void { gesture = undefined; }

  function finish(event: MouseEvent): void {
    if (event.button !== 0 || !gesture) return;
    const { before } = gesture;
    reset();
    const after = terminal.getSelectionPosition();
    if (!after || sameRange(before, after)) return;
    const selected = terminal.getSelection();
    if (selected) copy(selected);
  }

  screen.addEventListener('mousedown', begin, true);
  doc.addEventListener('mouseup', finish, true);
  doc.defaultView?.addEventListener('blur', reset);
  return function dispose(): void {
    reset();
    screen.removeEventListener('mousedown', begin, true);
    doc.removeEventListener('mouseup', finish, true);
    doc.defaultView?.removeEventListener('blur', reset);
  };
}
