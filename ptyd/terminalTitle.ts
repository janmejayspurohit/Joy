export type TerminalTitle = { partial: string; codexTitle?: string };

const OSC_START = '\x1b]';
const TITLE = /\x1b\](?:(?:0|2);([^\x07\x1b\x18\x1a]{0,128})|777;joy-codex-reset)(?:\x07|\x1b\\)/g;
const OSC_END = /[\x07\x18\x1a]|\x1b\\/;

export function observeTerminalTitle(state: TerminalTitle, chunk: string): void {
  if (!state.partial && !chunk.includes(OSC_START) && !chunk.endsWith('\x1b')) return;
  const output = state.partial + chunk;
  for (const [, title] of output.matchAll(TITLE)) {
    state.codexTitle = title?.startsWith('codex | ') ? title : undefined;
  }
  const start = output.lastIndexOf(OSC_START);
  const candidate = start < 0 ? '' : output.slice(start);
  if (candidate && candidate.length <= 160 && !OSC_END.test(candidate)) state.partial = candidate;
  else state.partial = output.endsWith('\x1b') ? '\x1b' : '';
}
