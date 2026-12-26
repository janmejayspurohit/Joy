import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type RefObject } from 'react';
import { SearchAddon, type ISearchResultChangeEvent } from '@xterm/addon-search';
import type { Terminal } from '@xterm/xterm';
import './terminalSearch.css';

const HIGHLIGHT_LIMIT = 1000;

type Props = { terminal: RefObject<Terminal | undefined>; focused: boolean };
type Search = { addon: SearchAddon; dispose: () => void };

export function TerminalSearch({ terminal, focused }: Props): ReactElement | null {
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const search = useRef<Search>(undefined);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<ISearchResultChangeEvent>();
  const disposeSearch = useCallback(function disposeSearch(): void {
    search.current?.dispose();
    search.current = undefined;
  }, []);
  const showSearch = useCallback(function showSearch(): void {
    if (input.current) {
      input.current.focus();
      input.current.select();
    } else {
      setOpen(true);
    }
  }, []);

  useEffect(function findShortcut() {
    if (!focused) return;
    function find(event: KeyboardEvent): void {
      if (event.defaultPrevented || !event.metaKey || event.altKey || event.ctrlKey || event.shiftKey || event.isComposing || event.key.toLowerCase() !== 'f') return;
      const target = event.target;
      if (!(target instanceof Node) || !(terminal.current?.element?.contains(target) || panel.current?.contains(target))) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) showSearch();
    }
    window.addEventListener('keydown', find, true);
    return () => window.removeEventListener('keydown', find, true);
  }, [focused, showSearch, terminal]);

  useEffect(function focusSearch() {
    if (open && focused) input.current?.focus();
  }, [open, focused]);

  useEffect(function closeInactiveSearch() {
    if (focused) return;
    disposeSearch();
    setOpen(false);
    setQuery('');
    setResult(undefined);
  }, [focused, disposeSearch]);

  useEffect(() => disposeSearch, [disposeSearch]);

  function find(text: string, direction: 'change' | 'next' | 'previous'): void {
    if (!text) {
      disposeSearch();
      setResult(undefined);
      return;
    }
    const term = terminal.current;
    if (!term) return;

    if (!search.current) {
      const addon = new SearchAddon({ highlightLimit: HIGHLIGHT_LIMIT });
      term.loadAddon(addon);
      const results = addon.onDidChangeResults(setResult);
      search.current = { addon, dispose() { results.dispose(); addon.dispose(); term.clearSelection(); } };
    }
    const { addon } = search.current;
    const style = getComputedStyle(panel.current ?? document.documentElement);
    const accent = style.getPropertyValue('--accent').trim();
    const decorations = {
      matchBorder: 'var(--ink-2)',
      activeMatchBorder: 'var(--accent)',
      matchOverviewRuler: accent,
      activeMatchColorOverviewRuler: accent,
    };
    if (direction === 'previous') addon.findPrevious(text, { decorations });
    else addon.findNext(text, { decorations, incremental: direction === 'change' });
  }

  function close(): void {
    disposeSearch();
    setResult(undefined);
    setOpen(false);
    setQuery('');
    terminal.current?.focus();
  }

  function searchKeys(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Enter' && !event.metaKey && !event.altKey && !event.ctrlKey && event.target === input.current) {
      event.preventDefault();
      event.stopPropagation();
      if (query) find(query, event.shiftKey ? 'previous' : 'next');
    }
  }

  if (!open || !focused) return null;
  const count = result?.resultCount ?? 0;
  const current = (result?.resultIndex ?? -1) + 1;
  const total = count >= HIGHLIGHT_LIMIT ? `${HIGHLIGHT_LIMIT}+` : String(count);
  let status = '';
  if (query && result) {
    if (!count) status = 'No matches';
    else if (current) status = `${current} / ${total}`;
    else status = `${total} matches`;
  }

  return (
    <div className="terminal-search" ref={panel} onKeyDown={searchKeys}>
      <label className="terminal-search-field">
        <span className="sr-only">Find in terminal</span>
        <input ref={input} value={query} placeholder="Find in terminal" spellCheck={false} autoComplete="off" onChange={(event) => {
          setQuery(event.target.value);
          find(event.target.value, 'change');
        }} />
      </label>
      <output>{status}</output>
      <button type="button" disabled={!count} title="Previous match (Shift+Enter)" onClick={() => find(query, 'previous')}><span aria-hidden="true">↑</span><span className="sr-only">Previous match</span></button>
      <button type="button" disabled={!count} title="Next match (Enter)" onClick={() => find(query, 'next')}><span aria-hidden="true">↓</span><span className="sr-only">Next match</span></button>
      <button type="button" title="Close terminal search (Esc)" onClick={close}><span aria-hidden="true">×</span><span className="sr-only">Close terminal search</span></button>
    </div>
  );
}
