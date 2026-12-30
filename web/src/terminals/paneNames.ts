import type { PtyInfo } from '../client.ts';
import { paneIds, placePanes } from './layout.ts';
import { getFocusedTerminal, intents, resolvePane } from './terminalCommands.ts';
import { readTerminalTabs } from './terminalSession.ts';

export type PaneName = { number: number; folder: string };
// The names are in the order of the panes.
type Panes = { names: Map<string, PaneName>; focused?: string };

// The panes as they are laid out now, counted tab by tab from left to right and top to bottom.
export function readPanes(ptys: readonly PtyInfo[], home: string): Panes {
  const ids = ptys.map(({ id }) => id);
  const tabs = placePanes(readTerminalTabs(localStorage), ids, intents);
  const cwds = new Map(ptys.map(({ id, cwd }) => [id, cwd]));
  const names = new Map(tabs.flatMap(paneIds).map((id, index) => {
    const cwd = cwds.get(id) ?? '';
    return [id, { number: index + 1, folder: cwd === home || cwd.startsWith(`${home}/`) ? `~${cwd.slice(home.length)}` : cwd }];
  }));
  return { names, focused: resolvePane(getFocusedTerminal(), ids) ?? ids.at(-1) };
}
