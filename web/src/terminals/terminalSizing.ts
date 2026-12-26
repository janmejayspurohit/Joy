import { Terminal, type ITerminalOptions } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import type { Typeface } from '../fonts.ts';
import type { Rect } from './layout.ts';

type TerminalSize = { cols: number; rows: number };
export const terminalBufferOptions = { scrollback: 20000 };

export function typefaceOptions({ family, size, weight, boldWeight }: Typeface): ITerminalOptions {
  return { fontFamily: family, fontSize: size, fontWeight: weight, fontWeightBold: boldWeight };
}

export function measureTerminalSizes(area: HTMLElement, rects: Rect[], typeface: Typeface): Map<string, TerminalSize> {
  const sizes = new Map<string, TerminalSize>();
  if (!area.clientWidth || !area.clientHeight || !rects.length) return sizes;
  const pane = document.createElement('section');
  const host = document.createElement('div');
  const terminal = new Terminal({ ...terminalBufferOptions, ...typefaceOptions(typeface) });
  const fit = new FitAddon();
  pane.className = 'term-pane';
  pane.dataset.paneHidden = '';
  pane.inert = true;
  host.className = 'term-host';
  pane.append(host);
  area.append(pane);
  try {
    terminal.loadAddon(fit);
    terminal.open(host);
    rects.forEach((rect) => {
      pane.style.width = `${rect.w * 100}%`;
      pane.style.height = `${rect.h * 100}%`;
      pane.toggleAttribute('data-right-edge', rect.x + rect.w >= 1 - Number.EPSILON);
      const size = fit.proposeDimensions();
      if (size && Number.isInteger(size.cols) && Number.isInteger(size.rows)) {
        sizes.set(rect.id, { cols: Math.min(size.cols, 1024), rows: Math.min(size.rows, 1024) });
      }
    });
  } catch {
    return sizes;
  } finally {
    terminal.dispose();
    pane.remove();
  }
  return sizes;
}
