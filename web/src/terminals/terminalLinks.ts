import type { IBuffer, ILink, ILinkHandler, ILinkProvider, Terminal } from '@xterm/xterm';
import { fileLink, findLinks } from '../links.ts';

export type LinkActions = {
  find: (paths: string[]) => Promise<(string | undefined)[]>;
  openUrl: (url: string) => void;
  openFile: (path: string, line?: number, column?: number) => void;
  hint?: (text: string) => void;
};
type Cell = { x: number; y: number };

const MAX_WRAPPED_ROWS = 24;
const HINT = '⌘-click to open';

function logicalLine(buffer: IBuffer, row: number): { text: string; cells: Cell[] } {
  let first = row;
  while (first > 0 && row - first < MAX_WRAPPED_ROWS && buffer.getLine(first)?.isWrapped) first -= 1;
  let text = '';
  const cells: Cell[] = [];
  for (let y = first; y - row < MAX_WRAPPED_ROWS; y += 1) {
    const line = buffer.getLine(y);
    if (!line || (y > first && !line.isWrapped)) break;
    for (let x = 0; x < line.length; x += 1) {
      const cell = line.getCell(x);
      if (!cell || cell.getWidth() === 0) continue;
      const chars = cell.getChars() || ' ';
      text += chars;
      for (let unit = 0; unit < chars.length; unit += 1) cells.push({ x: x + 1, y: y + 1 });
    }
  }
  return { text, cells };
}

function hover({ hint }: LinkActions): Pick<ILink, 'hover' | 'leave'> {
  return { hover: () => hint?.(HINT), leave: () => hint?.('') };
}

export function terminalLinkProvider(terminal: Pick<Terminal, 'buffer'>, actions: LinkActions): ILinkProvider {
  return {
    provideLinks(row, callback): void {
      const { text, cells } = logicalLine(terminal.buffer.active, row - 1);
      const found = findLinks(text).filter(({ start, end }) => cells[start].y <= row && cells[end - 1].y >= row);
      const files = found.flatMap(({ file }) => (file ? [file.path] : []));
      void (files.length ? actions.find(files) : Promise.resolve([])).catch(() => []).then(function show(paths): void {
        const existing = new Map(files.map((file, index) => [file, paths[index]]));
        callback(found.flatMap(({ start, end, url, file }): ILink[] => {
          const path = file && existing.get(file.path);
          if (!url && !path) return [];
          return [{
            text: text.slice(start, end), range: { start: cells[start], end: cells[end - 1] },
            decorations: { pointerCursor: true, underline: true }, ...hover(actions),
            activate(event): void {
              if (!event.metaKey) return;
              if (url) actions.openUrl(url);
              else if (path) actions.openFile(path, file?.line, file?.column);
            },
          }];
        }));
      });
    },
  };
}

// Programs can print a label with a hidden address, which xterm reports here instead of to the provider.
export function terminalLinkHandler(actions: LinkActions): ILinkHandler {
  return {
    allowNonHttpProtocols: true, ...hover(actions),
    activate(event, address): void {
      if (!event.metaKey) return;
      if (/^https?:\/\//i.test(address)) { actions.openUrl(address); return; }
      const file = fileLink(address);
      if (!file) return;
      void actions.find([file.path]).then(([path]) => { if (path) actions.openFile(path, file.line, file.column); }).catch(() => undefined);
    },
  };
}
