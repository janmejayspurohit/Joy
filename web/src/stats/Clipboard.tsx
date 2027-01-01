import { useEffect, useRef, useState, type ReactElement } from 'react';
import { CloseButton } from '../preview/CloseButton.tsx';
import { age, find, title, type Clip } from './clips.ts';

const COPIED_MS = 1400;
const ASKS_MS = 3000;
const SIGNS = {
  copy: 'M9 9h10v11H9zM15 9V4H5v11h4',
  copied: 'M5 12.5l4.6 4.6L19 7.5',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20',
  wipe: 'M7 7l10 10M17 7 7 17',
};

function Sign({ name }: { name: keyof typeof SIGNS }): ReactElement {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={SIGNS[name]} /></svg>;
}

// A value that goes away by itself.
function useBriefly<T>(ms: number): [T | undefined, (value: T | undefined) => void] {
  const [value, setValue] = useState<T>();
  useEffect(function forget() {
    if (value === undefined) return undefined;
    const timer = setTimeout(setValue, ms, undefined);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return [value, setValue];
}

export function Clipboard(): ReactElement {
  const [clips, setClips] = useState<Clip[]>([]);
  const [wanted, setWanted] = useState('');
  const [copied, setCopied] = useBriefly<number>(COPIED_MS);
  const [asks, setAsks] = useBriefly<true>(ASKS_MS);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => window.joyStats?.onClips(setClips), []);

  function clear(): void {
    if (!asks) { setAsks(true); return; }
    window.joyStats?.clearClips();
    setClips([]);
    setWanted('');
    setAsks(undefined);
  }

  const shown = clips.flatMap((clip) => {
    const found = find(title(clip), wanted);
    return found ? [{ clip, found }] : [];
  });
  return (
    <section className="clips" aria-label="Clipboard">
      <header>
        <label>
          <Sign name="search" />
          <input ref={input} aria-label="Search the clipboard" placeholder={clips.length ? `Search ${clips.length} ${clips.length === 1 ? 'item' : 'items'}` : 'Search'}
            value={wanted} onChange={(event) => setWanted(event.target.value)} disabled={!clips.length} spellCheck={false} />
          {wanted && <button type="button" className="clips-wipe" title="Clear the search" aria-label="Clear the search" onClick={() => { setWanted(''); input.current?.focus(); }}><Sign name="wipe" /></button>}
        </label>
        <button type="button" className="clips-clear" data-asks={asks} disabled={!clips.length} onClick={clear}>{asks ? `Clear all ${clips.length}?` : 'Clear'}</button>
        <CloseButton onClick={() => window.close()} />
      </header>
      {shown.length ? <ul>{shown.map(({ clip, found }) => {
        const done = copied === clip.id;
        return <li key={clip.id} data-copied={done ? '' : undefined}>
          {clip.picture && <img src={`data:image/png;base64,${clip.picture.png}`} alt="" />}
          <span>{found.before}<mark>{found.match}</mark>{found.after}</span>
          {found.more > 0 && <em>+{found.more} {found.more === 1 ? 'line' : 'lines'}</em>}
          <time>{done ? 'Copied' : age(Date.now() - clip.at)}</time>
          <button type="button" title="Copy again" aria-label={`Copy again: ${title(clip).slice(0, 60)}`} onClick={() => { window.joyStats?.copyClip(clip.id); setCopied(clip.id); }}><Sign name={done ? 'copied' : 'copy'} /></button>
        </li>;
      })}</ul> : <p>{clips.length ? `Nothing with “${wanted}”` : 'What you copy shows up here.'}</p>}
    </section>
  );
}
