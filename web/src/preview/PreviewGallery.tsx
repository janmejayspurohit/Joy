import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type ReactElement } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CloseButton } from './CloseButton.tsx';
import { readSource, sealPage } from './htmlPage.ts';
import { MARKDOWN_COMPONENTS } from './markdown.tsx';
import { markCommentsSent, saveComments } from '../comments/comments.ts';
import { PastAnswers } from './PastAnswers.tsx';
import { newsFromPins, NO_PINS, picturesForNews, type PreviewComments } from './pins.ts';
import { FRAME_SCRIPT, readFrameMessage } from './pinSpots.ts';
import { PreviewPins } from './PreviewPins.tsx';
import { IMAGE_TYPES, PreviewFeedbackComposer } from './PreviewFeedbackComposer.tsx';
import type { StoredAnswer } from '../../../core/preview.ts';
import { MAX_IMAGE_BYTES, MAX_IMAGES, MAX_PIN_PICTURES } from '../../../core/previewLimits.ts';
import './previewGallery.css';

export type VisualFile = { id: string; name: string; kind: 'image' | 'animation' | 'pdf' | 'video' | 'html' | 'markdown' | 'document' };
export type VisualPreview = { id: string; files: VisualFile[]; answers?: StoredAnswer[] };
export type PreviewDraft = { index: number; selected: Set<string>; feedback: string; images: File[]; pins: PreviewComments };
export type PreviewReply = { fileIds: string[]; feedback?: string; images: Blob[]; comments: string[] };

type GalleryProps = {
  preview: VisualPreview;
  // The chat that asked, when it is known.
  from?: string;
  onClose: (draft: PreviewDraft, answered?: boolean) => void;
  initialDraft?: PreviewDraft;
  onConfirm: (reply: PreviewReply) => Promise<void>;
  mediaUrl: (id: string) => string;
};

const kinds: Record<VisualFile['kind'], string> = {
  image: 'Image',
  animation: 'Animation',
  pdf: 'PDF',
  video: 'Video',
  html: 'Interactive preview',
  markdown: 'Markdown',
  document: 'Word document',
};

// Pages that style their own scrollbars and pointer still win, because their styles come later.
function pageStyle(): string {
  const theme = getComputedStyle(document.documentElement);
  return `:where(html){min-height:100%;cursor:crosshair}html{scrollbar-width:thin;scrollbar-color:${theme.getPropertyValue('--ink-3')} ${theme.getPropertyValue('--plane')}}`;
}

// Pictures that would make the answer too big stay behind. The words of each comment still say where it is.
function fittingPictures(pictures: Blob[], attached: File[]): Blob[] {
  let room = MAX_IMAGE_BYTES - attached.reduce((total, { size }) => total + size, 0);
  return pictures.slice(-MAX_PIN_PICTURES).filter(({ size }) => {
    if (size > room) return false;
    room -= size;
    return true;
  });
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer.types.includes('Files');
}

const PdfPage = lazy(() => import('./PdfPage.tsx')
  .then(({ PdfPage }) => ({ default: PdfPage }))
  .catch(() => ({ default: UnavailablePreview })));

function UnavailablePreview(): ReactElement {
  return <p role="status">This preview couldn’t be loaded.</p>;
}

function TextPreview({ src, name, kind, onClose, onDragging }: {
  src: string; name: string; kind: 'html' | 'markdown' | 'document'; onClose: () => void; onDragging: () => void;
}): ReactElement {
  const [html, setHtml] = useState<string>();
  const [failed, setFailed] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(function hearFrame() {
    if (kind === 'markdown') return undefined;
    function receive(event: MessageEvent<unknown>): void {
      const message = readFrameMessage(event, frame.current);
      if (message?.escape && document.activeElement === frame.current) onClose();
      if (message?.dragging) onDragging();
    }
    window.addEventListener('message', receive);
    return function stop(): void { window.removeEventListener('message', receive); };
  }, [kind, onClose, onDragging]);

  useEffect(function readText() {
    const abort = new AbortController();
    void readSource(src, abort.signal).then((source) => {
      if (abort.signal.aborted) return;
      setHtml(kind === 'markdown' ? source : sealPage(source, FRAME_SCRIPT, pageStyle(), kind === 'html'));
    }).catch(() => {
      if (!abort.signal.aborted) setFailed(true);
    });
    return function cancel(): void { abort.abort(); };
  }, [kind, src]);

  if (failed) return <UnavailablePreview />;
  if (html === undefined) return <p role="status">Loading preview…</p>;
  if (kind === 'markdown') {
    return <article className="md visual-preview-markdown">
      <div data-pins="">
        <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>{html}</ReactMarkdown>
      </div>
    </article>;
  }
  return <iframe ref={frame} data-pins="" className="visual-preview-frame" title={name} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={html} />;
}

function PreviewMedia({ file, src, onClose, onDragging }: { file: VisualFile; src: string; onClose: () => void; onDragging: () => void }): ReactElement {
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);

  if (failed) return <UnavailablePreview />;
  switch (file.kind) {
    case 'pdf':
      return <Suspense fallback={<p role="status">Loading PDF…</p>}><PdfPage src={src} name={file.name} /></Suspense>;
    case 'html':
    case 'markdown':
    case 'document':
      return <TextPreview src={src} name={file.name} kind={file.kind} onClose={onClose} onDragging={onDragging} />;
    case 'video':
      return <video aria-labelledby="visual-preview-file" className="visual-preview-video" src={src}
        controls playsInline preload="metadata" onError={() => setFailed(true)} />;
    case 'animation':
      return <div className="visual-preview-animation">
        {playing && <img data-pins="" src={src} alt={file.name} onError={() => setFailed(true)} />}
        <button type="button" onClick={() => setPlaying(!playing)}>{playing ? 'Stop animation' : 'Play animation'}</button>
      </div>;
    case 'image':
      return <img data-pins="" className="visual-preview-image" src={src} alt={file.name} onError={() => setFailed(true)} />;
  }
}

function countOf(count: number, thing: string): string {
  return `${count} ${thing}${count === 1 ? '' : 's'}`;
}

function GalleryChoice({ file, src, current, selected, picked, comments, saving, onNavigate, onToggle }: {
  file: VisualFile; src: string; current: boolean; selected: boolean; picked: boolean; comments: number; saving: boolean;
  onNavigate: () => void; onToggle: () => void;
}): ReactElement {
  const option = useRef<HTMLDivElement>(null);
  const [broken, setBroken] = useState(false);
  useEffect(function reveal() {
    if (current) option.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);

  return <div ref={option} className="visual-preview-option">
    <button type="button" className="visual-preview-choice" aria-current={current || undefined}
      title={file.name} onClick={onNavigate}>
      {file.kind === 'image' && !broken && <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />}
      <span className="visual-preview-choice-label">
        <span className="visual-preview-choice-kind">{kinds[file.kind]}</span>
        <span className="visual-preview-choice-name">{file.name}</span>
      </span>
    </button>
    <label className="visual-preview-mark">
      <input type="checkbox" checked={selected} disabled={saving} onChange={onToggle} />
      <span className="sr-only">Select {file.name}</span>
    </label>
    <div className="visual-preview-badges">
      {picked && <span className="visual-preview-picked">You picked this</span>}
      {comments > 0 && <span>{countOf(comments, 'comment')}</span>}
    </div>
  </div>;
}

function PreviewDialog({ preview, from, onClose, initialDraft, onConfirm, mediaUrl }: GalleryProps): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const confirmationPending = useRef(false);
  const title = useId();
  const [index, setIndex] = useState(initialDraft?.index ?? 0);
  const [selected, setSelected] = useState(() => initialDraft?.selected ?? new Set<string>());
  const [feedback, setFeedback] = useState(initialDraft?.feedback ?? '');
  const [images, setImages] = useState(initialDraft?.images ?? []);
  const [pins, setPins] = useState(initialDraft?.pins ?? NO_PINS);
  const [dictating, setDictating] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const file = preview.files[index] ?? preview.files[0];
  const count = preview.files.length;
  const news = newsFromPins(pins, preview.files);
  const canSubmit = selected.size > 0 || images.length > 0 || news.length > 0 || Boolean(feedback.trim());
  const allSelected = selected.size === count;
  const last = preview.answers?.[0].result;
  const picks = last?.status === 'selected' ? last.files.map(({ position }) => position) : [];

  useLayoutEffect(function open() {
    const element = dialog.current;
    if (!element) return undefined;
    const returnFocus = document.activeElement;
    element.showModal();
    return function restoreFocus(): void {
      element.close();
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, []);

  function turnTo(position: number): void {
    setPins(saveComments);
    setIndex(Math.max(0, Math.min(count - 1, position)));
  }

  function close(): void {
    if (!dictating && !confirmationPending.current) onClose({ index, selected, feedback, images, pins: saveComments(pins) });
  }

  function toggleSelection(id: string): void {
    if (confirmationPending.current) return;
    setSelectionError('');
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll(checked: boolean): void {
    if (confirmationPending.current) return;
    setSelectionError('');
    setSelected(new Set(checked ? preview.files.map(({ id }) => id) : []));
  }

  function changeFeedback(value: string): void {
    setFeedback(value);
    setSelectionError('');
  }

  // So that typing or a double Space works at once. A comment that is being written keeps the cursor.
  function returnToAnswer(): void {
    if (!document.activeElement?.closest('.comment-card')) dialog.current?.querySelector<HTMLElement>('.composer-field')?.focus({ preventScroll: true });
  }

  function removeImage(image: File): void {
    setImages(images.filter(other => other !== image));
    returnToAnswer();
  }

  function addImages(files: FileList): void {
    if (confirmationPending.current) return;
    returnToAnswer();
    const added = Array.from(files).filter(({ type }) => IMAGE_TYPES.includes(type));
    const next = [...images, ...added];
    if (added.length < files.length) setSelectionError('Only PNG, JPEG, GIF and WebP images can be attached.');
    else if (next.length > MAX_IMAGES || next.reduce((total, { size }) => total + size, 0) > MAX_IMAGE_BYTES) {
      setSelectionError(`Attach up to ${MAX_IMAGES} images, ${MAX_IMAGE_BYTES / 1024 ** 2} MB in all.`);
    } else {
      setSelectionError('');
      setImages(next);
    }
  }

  async function confirmSelection(value = feedback): Promise<void> {
    const note = value.trim();
    if ((!selected.size && !note && !images.length && !news.length) || confirmationPending.current) return;
    const element = dialog.current;
    confirmationPending.current = true;
    const saved = saveComments(pins);
    setPins(saved);
    setSaving(true);
    setSelectionError('');
    try {
      await onConfirm({
        fileIds: preview.files.filter(({ id }) => selected.has(id)).map(({ id }) => id), feedback: note || undefined,
        images: [...images, ...fittingPictures(picturesForNews(saved.comments), images)], comments: news,
      });
    } catch (error) {
      if (dialog.current === element && element?.open) {
        setSelectionError(error instanceof Error ? error.message : 'Couldn’t submit your response. Try again.');
      }
      return;
    } finally {
      confirmationPending.current = false;
      if (dialog.current === element && element?.open) setSaving(false);
    }
    if (dialog.current === element && element?.open) onClose({ index, selected: new Set(), feedback: '', images: [], pins: markCommentsSent(saved) }, true);
  }

  let progress = `${selected.size} selected`;
  if (news.length) progress = [selected.size && progress, `${countOf(news.length, 'comment')} to send`].filter(Boolean).join(' · ');
  else if (!selected.size && pins.comments.some(({ sent }) => sent)) progress = '✓ Sent to Claude';

  return (
    <dialog ref={dialog} className="visual-preview" aria-labelledby={title}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      onKeyDown={(event) => {
        if (count < 2 || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (event.target instanceof Element && event.target.closest('video, input, textarea, select, [contenteditable]')) return;
        event.preventDefault();
        event.stopPropagation();
        turnTo(index + (event.key === 'ArrowLeft' ? -1 : 1));
      }}
      onPaste={(event) => {
        if (!event.clipboardData.files.length) return;
        event.preventDefault();
        addImages(event.clipboardData.files);
      }}
      // No mouse moves arrive during a drag, so this one is over.
      onPointerMove={dragging ? () => setDragging(false) : undefined}
      onDragEnter={(event) => { if (hasFiles(event)) setDragging(true); }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDragging(false);
        window.joy?.comeToFront?.();
        addImages(event.dataTransfer.files);
      }}>
      <div className="preview-panel" data-dragging={dragging ? '' : undefined}>
        <header>
          <div className="visual-preview-heading">
            <h2 id={title}>{from ? `Preview from ${from}` : 'Preview in Joy'}</h2>
            <p id="visual-preview-file" title={file.name}>{file.name}</p>
          </div>
          {count > 1 && <output className="visual-preview-position" aria-live="polite">{index + 1} of {count}</output>}
          <CloseButton onClick={close} disabled={saving || dictating} />
        </header>
        <div ref={stage} className="visual-preview-stage" data-kind={file.kind}>
          <PreviewMedia key={file.id} file={file} src={mediaUrl(file.id)} onClose={close} onDragging={() => setDragging(true)} />
          <PreviewPins key={`${file.id} pins`} stage={stage} file={file.id} pins={pins} setPins={setPins} />
          {count > 1 && <>
            <button type="button" className="preview-nav previous" onClick={() => turnTo(index - 1)} aria-disabled={index === 0}>
              <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15.5 5-7 7 7 7" /></svg>
              <span className="sr-only">Previous preview</span>
            </button>
            <button type="button" className="preview-nav next" onClick={() => turnTo(index + 1)} aria-disabled={index === count - 1}>
              <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8.5 5 7 7-7 7" /></svg>
              <span className="sr-only">Next preview</span>
            </button>
          </>}
        </div>
        <div className="visual-preview-choices">
          <div className="preview-strip visual-preview-strip"
            onWheel={(event) => { if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY; }}>
            {preview.files.map((candidate, position) => (
              <GalleryChoice key={candidate.id} file={candidate} src={mediaUrl(candidate.id)}
                current={position === index} selected={selected.has(candidate.id)} picked={picks.includes(position + 1)} comments={pins.comments.filter(({ file: on, text }) => on === candidate.id && text).length} saving={saving}
                onNavigate={() => turnTo(position)} onToggle={() => toggleSelection(candidate.id)} />
            ))}
          </div>
          <label className="visual-preview-select-all">
            <input type="checkbox" checked={allSelected} disabled={saving}
              ref={(element) => { if (element) element.indeterminate = selected.size > 0 && !allSelected; }}
              onChange={(event) => toggleAll(event.currentTarget.checked)} />
            <span>Select All</span>
          </label>
        </div>
        {preview.answers && <PastAnswers answers={preview.answers} />}
        <footer>
          <div className="visual-preview-selection"><output aria-live="polite">{progress}</output></div>
          <PreviewFeedbackComposer value={feedback} onChange={changeFeedback}
            onSubmit={confirmSelection} images={images} onAddImages={addImages} onRemoveImage={removeImage} disabled={saving} canSubmit={canSubmit} onDictationActive={setDictating} dropping={dragging} />
          {selectionError && <p className="visual-preview-selection-error" role="status">{selectionError}</p>}
        </footer>
      </div>
    </dialog>
  );
}

export function PreviewGallery(props: GalleryProps): ReactElement | null {
  if (!props.preview.files.length) return null;
  return <PreviewDialog key={props.preview.id} {...props} />;
}
