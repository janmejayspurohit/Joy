import { createContext, memo, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactElement } from 'react';
import type { Element } from 'hast';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PreviewGallery } from '../../../core/preview.ts';
import { MAX_COMMENT_LENGTH } from '../comments/CommentCard.tsx';
import { saveComments } from '../comments/comments.ts';
import { Pins, samePlaces, type Places } from '../comments/Pins.tsx';
import { CommentIcon } from '../icons.tsx';
import { CloseButton } from '../preview/CloseButton.tsx';
import { MARKDOWN_COMPONENTS } from '../preview/markdown.tsx';
import { textOffset } from '../textPlaces.ts';
import { SpokenField } from '../voice/SpokenField.tsx';
import { EMPTY_REVIEW, markSent, newsForClaude, showLines, type PlanComment, type PlanReview } from './planComments.ts';
import { numberLines, wholeLine, type Anchor } from './planLines.ts';
import { anchorRange, clickedLine, placePins } from './planPins.ts';
import './planPanel.css';

type Props = {
  plan: PreviewGallery;
  from: string;
  // What was written on each plan, kept while its panel is closed.
  reviews: Map<string, PlanReview>;
  mediaUrl: (id: string) => string;
  onSubmit: (fileIds: string[], feedback: string | undefined) => Promise<void>;
  onClose: () => void;
};
type Selected = { anchor: Anchor; left: number; top: number };

const HIGHLIGHT = 'plan-comment';
const ChangedLines = createContext<ReadonlySet<number>>(new Set());

function selectedWords(root: HTMLElement): Selected | undefined {
  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return undefined;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return undefined;
  const places = [...root.querySelectorAll<HTMLElement>('[data-line]')].filter((line) => range.intersectsNode(line)).map((line) => ({
    line: Number(line.dataset.line),
    start: line.contains(range.startContainer) ? textOffset(line, range.startContainer, range.startOffset) : 0,
    end: line.contains(range.endContainer) ? textOffset(line, range.endContainer, range.endOffset) : line.textContent.length,
  })).filter(({ start, end }) => end > start);
  const [first, last] = [places.at(0), places.at(-1)];
  if (!first || !last) return undefined;
  const words = range.getBoundingClientRect();
  const box = root.getBoundingClientRect();
  return {
    anchor: { from: { line: first.line, at: first.start }, to: { line: last.line, at: last.end } },
    left: words.left - box.left, top: words.top - box.top + root.scrollTop,
  };
}

function Line({ node, ...content }: { node?: Element }): ReactElement | null {
  const changed = useContext(ChangedLines);
  if (!node) return null;
  const Tag = node.tagName as 'p';
  const isChanged = changed.has(Number(node.properties.dataLine));
  return <div className="plan-line" data-changed={isChanged ? '' : undefined}>
    <Tag {...content} />
    {isChanged && <small>Changed</small>}
  </div>;
}

const COMPONENTS: Components = { ...MARKDOWN_COMPONENTS, p: Line, h1: Line, h2: Line, h3: Line, h4: Line, h5: Line, h6: Line, pre: Line, table: Line };

const PlanText = memo(function PlanText({ source }: { source: string }): ReactElement {
  return <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={[numberLines]} components={COMPONENTS}>{source}</ReactMarkdown>;
});

export function PlanPanel({ plan, from, reviews, mediaUrl, onSubmit, onClose }: Props): ReactElement {
  const page = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [review, setReview] = useState(() => saveComments(reviews.get(plan.id) ?? EMPTY_REVIEW));
  const [open, setOpen] = useState<string>();
  const [places, setPlaces] = useState<Places>(new Map());
  const [selected, setSelected] = useState<Selected>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [file] = plan.files;
  const { source, lines, comments } = review;
  const writing = comments.some(({ draft }) => draft !== undefined);
  const news = newsForClaude(review);
  const told = Boolean(review.noteSent) || comments.some(({ sent }) => sent);
  const approved = plan.answers?.[0].result.status === 'selected';

  useEffect(function keepReview() { reviews.set(plan.id, review); }, [plan.id, review, reviews]);

  // A new version waits until the comment being written is finished.
  const wanted = file.id === review.file || writing || sending ? undefined : file.id;
  useEffect(function readPlan() {
    if (!wanted) return undefined;
    const abort = new AbortController();
    void fetch(mediaUrl(wanted), { signal: abort.signal, credentials: 'omit', redirect: 'error' }).then(async (response) => {
      if (!response.ok) throw new Error('Plan is unavailable.');
      const text = await response.text();
      setReview((current) => ({ ...current, file: wanted, source: text }));
      setError('');
    }).catch(() => { if (!abort.signal.aborted) setError('This plan couldn’t be loaded.'); });
    return () => abort.abort();
  }, [mediaUrl, wanted]);

  useLayoutEffect(function readLines() {
    const shown = [...page.current?.querySelectorAll('[data-line]') ?? []].map(({ textContent }) => textContent);
    if (source) setReview((current) => showLines(current, shown));
  }, [source]);

  useLayoutEffect(function markWords() {
    const root = page.current;
    if (!root) return undefined;
    CSS.highlights.set(HIGHLIGHT, new Highlight(...comments.filter(({ spot }) => !spot).flatMap((comment) => anchorRange(root, comment))));
    return () => { CSS.highlights.delete(HIGHLIGHT); };
  }, [comments, lines]);

  useLayoutEffect(function followText() {
    const [root, content] = [page.current, text.current];
    if (!root || !content) return undefined;
    function place(): void {
      if (!root) return;
      const next = placePins(root, comments, open);
      setPlaces((current) => samePlaces(current, next) ? current : next);
    }
    place();
    const size = new ResizeObserver(place);
    size.observe(content);
    return () => size.disconnect();
  }, [comments, lines, open]);

  useEffect(function watchSelection() {
    function select(): void { setSelected(page.current ? selectedWords(page.current) : undefined); }
    document.addEventListener('selectionchange', select);
    return () => document.removeEventListener('selectionchange', select);
  }, []);

  function comment(about: Anchor & Pick<PlanComment, 'spot'>): void {
    const id = crypto.randomUUID();
    document.getSelection()?.removeAllRanges();
    setReview((current) => {
      const saved = saveComments(current);
      const number = 1 + Math.max(0, ...saved.comments.map((written) => written.number));
      return { ...saved, comments: [...saved.comments, { ...about, id, number, text: '', draft: '' }] };
    });
    setOpen(id);
  }

  function dropPin({ target, clientX: left, clientY: top }: MouseEvent<HTMLDivElement>): void {
    if (!(target instanceof HTMLElement) || target.closest('a, button, input, .comment-pins') || !document.getSelection()?.isCollapsed) return;
    const clicked = page.current && clickedLine(page.current, { left, top });
    if (clicked) comment({ ...wholeLine(lines, clicked.line), spot: clicked.spot });
  }

  function openPin(id: string | undefined): void {
    setReview(saveComments);
    setOpen(id);
  }

  async function submit(approve: boolean, current = review): Promise<void> {
    const update = newsForClaude(current);
    if (sending || !current.file || (!approve && !update.length)) return;
    const saved = saveComments(current);
    setReview(saved);
    setOpen(undefined);
    setSending(true);
    setError('');
    try {
      // Approves the version on screen, never a newer one that has not been shown.
      await onSubmit(approve ? [current.file] : [], update.join('\n') || undefined);
      const done = markSent(saved);
      reviews.set(plan.id, done);
      setReview(done);
      if (approve) onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Couldn’t submit your comments. Try again.');
    } finally {
      setSending(false);
    }
  }

  let progress = 'No comments yet';
  if (news.length) progress = `${news.length} ${told ? 'change' : 'comment'}${news.length > 1 ? 's' : ''} to submit`;
  else if (approved) progress = '✓ Approved';
  else if (told) progress = '✓ Sent to Claude';

  return <aside className="plan" aria-label={`Plan from ${from}`}
    onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) onClose(); }}>
    <header>
      <h2>Plan from {from}</h2>
      {plan.version && <small>Version {plan.version}</small>}
      <CloseButton onClick={onClose} />
    </header>
    <div ref={page} className="plan-page md" onPointerDown={() => setSelected(undefined)} onClick={dropPin}>
      <div ref={text}><ChangedLines value={review.changed}><PlanText source={source} /></ChangedLines></div>
      <Pins comments={comments} places={places} area={page.current} scrolls open={open} onOpen={openPin} onChange={setReview} />
      {selected && <button type="button" className="tiny plan-select" style={{ left: selected.left, top: selected.top }}
        onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()} onClick={() => comment(selected.anchor)}>
        <CommentIcon />Comment
      </button>}
    </div>
    <footer>
      <SpokenField label="Anything else? Type or speak…" value={review.note} maxLength={MAX_COMMENT_LENGTH} disabled={sending}
        onChange={(note) => setReview((current) => ({ ...current, note }))} onEnter={(note) => void submit(false, { ...review, note })} />
      <div className="plan-actions">
        <output aria-live="polite">{progress}</output>
        <button type="button" disabled={sending || !lines.length} onClick={() => void submit(true)}>Approve plan</button>
        <button type="button" className="primary" disabled={sending || !news.length} onClick={() => void submit(false)}>{told ? 'Submit again' : 'Submit'}</button>
      </div>
      {error && <p role="status">{error}</p>}
    </footer>
  </aside>;
}
