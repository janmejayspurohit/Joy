import { useId, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { PreviewFile, PreviewGallery } from '../../../core/preview.ts';
import { isPlan } from '../../../core/previewLimits.ts';
import { PictureIcon, PlanIcon } from '../icons.tsx';
import type { readPanes } from '../terminals/paneNames.ts';
import { CloseButton } from './CloseButton.tsx';
import { PageThumbnail } from './PageThumbnail.tsx';
import { shortTime } from './shortTime.ts';
import './previewHistory.css';

type CardProps = { preview: PreviewGallery; name: string; repeated: boolean; mediaUrl: (id: string) => string; onOpen: (id: string) => void };
type Props = Pick<CardProps, 'mediaUrl' | 'onOpen'> & { previews: PreviewGallery[]; panes: ReturnType<typeof readPanes>; onClose: () => void };

function status({ files, answers, seen, onItsWay }: PreviewGallery): { label: string; title?: string } {
  if (onItsWay) return { label: 'On its way', title: 'Your answer arrives when you have answered Claude’s question' };
  const answer = answers?.[0].result;
  if (!answer) return { label: seen ? 'Seen' : 'New' };
  const label = '✓ Answered';
  if (isPlan(files)) return { label, title: answer.status === 'selected' ? 'You approved this plan' : 'You sent comments' };
  return { label, title: answer.status === 'selected' ? `You picked ${answer.files.map(({ name }) => name).join(', ')}` : 'You answered' };
}

// A title comes as it is written in the page, where & is &amp;.
function plainText(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').documentElement.textContent ?? '';
}

function previewName([first, ...others]: PreviewFile[]): string {
  const name = first.title ? plainText(first.title) : first.name;
  return others.length ? `${name} and ${others.length} more` : name;
}

function Thumbnail({ files, mediaUrl }: { files: PreviewFile[]; mediaUrl: CardProps['mediaUrl'] }): ReactElement {
  const [{ id, kind }] = files;
  if (kind === 'html') return <PageThumbnail src={mediaUrl(id)} />;
  if (kind === 'image') return <img src={mediaUrl(id)} alt="" loading="lazy" decoding="async" />;
  return isPlan(files) ? <PlanIcon /> : <PictureIcon />;
}

function PreviewCard({ preview, name, repeated, mediaUrl, onOpen }: CardProps): ReactElement {
  const { label, title } = status(preview);
  return <button type="button" className="preview-card" data-status={label} title={title ? `${name}. ${title}` : name} onClick={() => onOpen(preview.id)}>
    <span className="preview-card-picture"><Thumbnail files={preview.files} mediaUrl={mediaUrl} /></span>
    <b className="preview-card-name" data-repeated={repeated ? '' : undefined}><span>{name}</span>{repeated && ' (earlier copy)'}</b>
    <span className="preview-card-status">{label}</span>
    <time>{shortTime(preview.opened)}</time>
  </button>;
}

export function PreviewHistory({ previews, panes: { names, focused }, mediaUrl, onOpen, onClose }: Props): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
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

  const panes = [...names].map(([id, { number, folder }]) => ({
    id, folder, label: id === focused ? 'This pane' : `Pane ${number}`, previews: previews.filter(({ terminal }) => terminal === id),
  })).sort((first, second) => Number(second.id === focused) - Number(first.id === focused));
  const elsewhere = { id: '', folder: '', label: 'Outside Joy’s panes', previews: previews.filter(({ terminal }) => !terminal || !names.has(terminal)) };

  function cards(group: PreviewGallery[]): ReactElement[] {
    const newer = new Set<string>();
    return group.map((preview) => {
      const name = previewName(preview.files);
      const repeated = newer.has(name);
      newer.add(name);
      return <PreviewCard key={preview.id} preview={preview} name={name} repeated={repeated} mediaUrl={mediaUrl} onOpen={onOpen} />;
    });
  }

  return <dialog ref={dialog} className="preview-history" data-empty={previews.length ? undefined : ''} aria-labelledby={title}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div>
      <header>
        <h2 id={title}>Previews</h2>
        {previews.length > 0 && <p>{previews.length === 1 ? '1 preview' : `${previews.length} previews, newest first`}</p>}
        <CloseButton onClick={onClose} />
      </header>
      {previews.length ? <div className="preview-groups">
        {[...panes, elsewhere].filter((group) => group.previews.length).map((group) => <section key={group.id} data-focused={group.id === focused ? '' : undefined}>
          <h3><b>{group.label}</b><span>{group.folder}</span></h3>
          <div>{cards(group.previews)}</div>
        </section>)}
      </div> : <p>No previews yet. When a chat shows you something, it stays here.</p>}
    </div>
  </dialog>;
}
