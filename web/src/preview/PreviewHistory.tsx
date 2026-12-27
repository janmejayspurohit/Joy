import { useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import type { PreviewGallery } from '../../../core/preview.ts';
import { isPlan } from '../../../core/previewLimits.ts';
import { PictureIcon, PlanIcon } from '../icons.tsx';
import { paneIds, paneRects, type Rect } from '../terminals/layout.ts';
import type { readPanes } from '../terminals/paneNames.ts';
import { CloseButton } from './CloseButton.tsx';
import { shortTime } from './shortTime.ts';
import './previewHistory.css';

type CardProps = { preview: PreviewGallery; mediaUrl: (id: string) => string; onOpen: (id: string) => void };
type Props = Omit<CardProps, 'preview'> & { previews: PreviewGallery[]; panes: ReturnType<typeof readPanes>; onClose: () => void };

const MAX_PICTURES = 3;
const WHOLE_WINDOW = { x: 0, y: 0, w: 1, h: 1 };

function status({ files, answers, seen, onItsWay }: PreviewGallery): { label: string; title?: string } {
  if (onItsWay) return { label: 'On its way', title: 'Your answer arrives when Claude finishes its turn' };
  const answer = answers?.[0].result;
  if (!answer) return { label: seen ? 'Waiting' : 'New' };
  if (isPlan(files)) return answer.status === 'selected' ? { label: '✓', title: 'You approved this plan' } : { label: 'Sent', title: 'You sent comments' };
  return { label: '✓', title: answer.status === 'selected' ? `You picked ${answer.files.map(({ name }) => name).join(', ')}` : 'You answered' };
}

function PreviewCard({ preview, mediaUrl, onOpen }: CardProps): ReactElement {
  const { id, files, opened } = preview;
  const name = files.length > 1 ? `${files[0].name} and ${files.length - 1} more` : files[0].name;
  const pictures = files.filter(({ kind }) => kind === 'image').slice(0, MAX_PICTURES);
  const { label, title } = status(preview);
  const placeholder = isPlan(files) ? <PlanIcon /> : <PictureIcon />;
  return <button type="button" className="preview-card" data-status={label} title={title ? `${name}. ${title}` : name} onClick={() => onOpen(id)}>
    <span className="preview-card-picture">
      {pictures.length ? pictures.map((file) => <img key={file.id} src={mediaUrl(file.id)} alt="" loading="lazy" decoding="async" />) : placeholder}
    </span>
    <span className="preview-card-name">{name}</span>
    <time>{shortTime(opened)}</time>
    <span className="preview-card-status">{label}</span>
  </button>;
}

// Shows as many cards as fit. A last tile stands for the rest, so nothing scrolls.
function PreviewShelf({ previews, onMore, ...card }: Omit<CardProps, 'preview'> & { previews: PreviewGallery[]; onMore?: () => void }): ReactElement {
  const shelf = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(Infinity);
  useLayoutEffect(function measure() {
    const element = shelf.current;
    if (!element) return undefined;
    function fit(): void {
      if (!element) return;
      const { gridTemplateColumns, gridAutoRows, rowGap } = getComputedStyle(element);
      const gap = parseFloat(rowGap);
      const rows = Math.floor((element.clientHeight + gap) / (parseFloat(gridAutoRows) + gap));
      setRoom(gridTemplateColumns.split(' ').length * Math.max(1, rows));
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const shown = onMore && previews.length > room ? previews.slice(0, room - 1) : previews;
  return <div ref={shelf} className="preview-shelf" data-all={onMore ? undefined : ''}>
    {shown.map((preview) => <PreviewCard key={preview.id} preview={preview} {...card} />)}
    {shown.length < previews.length && <button type="button" className="preview-more" onClick={onMore}><b>+{previews.length - shown.length}</b>earlier</button>}
    {!previews.length && <p>No previews</p>}
  </div>;
}

export function PreviewHistory({ previews, panes: { tabs, names, focused }, mediaUrl, onOpen, onClose }: Props): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [chosenTab, setChosenTab] = useState<string>();
  const [zoomed, setZoomed] = useState<string>();
  useLayoutEffect(function open() {
    const element = dialog.current;
    if (!element) return undefined;
    const previous = document.activeElement;
    element.showModal();
    return function restoreFocus(): void {
      element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const ordered = [...previews.filter(({ answers }) => !answers), ...previews.filter(({ answers }) => answers)];
  const elsewhere = ordered.filter(({ terminal }) => !terminal || !names.has(terminal));
  const pages = tabs.map((tab) => ({ id: paneIds(tab)[0], panes: paneIds(tab), rects: paneRects(tab) }))
    .filter((page) => page.panes.includes(focused ?? '') || ordered.some(({ terminal }) => terminal && page.panes.includes(terminal)));
  const page = pages.find(({ id }) => id === chosenTab) ?? (chosenTab === '' ? undefined : pages.find((candidate) => candidate.panes.includes(focused ?? '')));
  const zoom = page?.panes.find((id) => id === zoomed);
  const rects: Rect[] = zoom ? [{ id: zoom, ...WHOLE_WINDOW }] : page?.rects ?? [{ id: '', ...WHOLE_WINDOW }];

  function choose(tab: string): void {
    setZoomed(undefined);
    setChosenTab(tab);
  }

  function heading(id: string): ReactElement {
    const pane = names.get(id);
    if (!pane) return <>Outside Joy’s panes</>;
    return <>{id === focused ? <mark>This pane</mark> : `Pane ${pane.number}`} · {pane.folder}</>;
  }

  return <dialog ref={dialog} className="preview-history" data-empty={previews.length ? undefined : ''} aria-labelledby={title}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div>
      <header>
        <h2 id={title}>Previews</h2>
        {zoom && <button type="button" className="tiny" onClick={() => setZoomed(undefined)}>‹ All panes</button>}
        {!zoom && pages.length + Number(elsewhere.length > 0) > 1 && <nav>
          {pages.map(({ id, panes }) => <button key={id} type="button" className="tiny" aria-pressed={id === page?.id} onClick={() => choose(id)}>
            {panes.length > 1 ? `Panes ${names.get(panes[0])?.number}–${names.get(panes[panes.length - 1])?.number}` : `Pane ${names.get(id)?.number}`}
          </button>)}
          {elsewhere.length > 0 && <button type="button" className="tiny" aria-pressed={!page} onClick={() => choose('')}>Other</button>}
        </nav>}
        <CloseButton onClick={onClose} />
      </header>
      {previews.length ? <div className="preview-panes">
        {rects.map(({ id, x, y, w, h }) => <section key={id} data-focused={id && id === focused ? '' : undefined}
          style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}>
          <div>
            <h3>{heading(id)}</h3>
            <PreviewShelf previews={id ? ordered.filter(({ terminal }) => terminal === id) : elsewhere}
              mediaUrl={mediaUrl} onOpen={onOpen} onMore={zoom || !id ? undefined : () => setZoomed(id)} />
          </div>
        </section>)}
      </div> : <p>No previews yet. When a chat shows you something, it stays here.</p>}
    </div>
  </dialog>;
}
