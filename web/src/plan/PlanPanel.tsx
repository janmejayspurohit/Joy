import { createContext, memo, useContext, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactElement, type SetStateAction } from 'react';
import type { Element } from 'hast';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PreviewGallery } from '../../../core/preview.ts';
import { CommentIcon } from '../icons.tsx';
import { CloseButton } from '../preview/CloseButton.tsx';
import { MARKDOWN_COMPONENTS } from '../preview/markdown.tsx';
import { textOffset, textPlace } from '../textPlaces.ts';
import { SpokenField } from '../voice/SpokenField.tsx';
import { EMPTY_REVIEW, markSent, newsForClaude, removeComment, saveComment, saveComments, showLines, type PlanComment, type PlanReview } from './planComments.ts';
import { numberLines, wholeLine, type Anchor } from './planLines.ts';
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
type Commenting = { review: PlanReview; setReview: Dispatch<SetStateAction<PlanReview>>; comment: (anchor: Anchor) => void };
type Selected = { anchor: Anchor; left: number; top: number };

const MAX_COMMENT_LENGTH = 1000;
const HIGHLIGHT = 'plan-comment';
const Commenting = createContext<Commenting | undefined>(undefined);

function planLine(root: ParentNode, line: number): HTMLElement | null {
  return root.querySelector(`[data-line="${line}"]`);
}

function anchorRange(root: ParentNode, { from, to }: Anchor): Range[] {
  const [first, last] = [planLine(root, from.line), planLine(root, to.line)];
  if (!first || !last) return [];
  const range = document.createRange();
  range.setStart(...textPlace(first, from.at));
  range.setEnd(...textPlace(last, to.at));
  return [range];
}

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

function Comment({ comment }: { comment: PlanComment }): ReactElement | null {
  const commenting = useContext(Commenting);
  if (!commenting) return null;
  const { setReview } = commenting;
  const { id, text, draft, sent } = comment;
  const write = (words?: string): void => setReview((review) => ({
    ...review, comments: review.comments.map((candidate) => candidate.id === id ? { ...candidate, draft: words } : candidate),
  }));
  if (draft !== undefined) {
    return <div className="plan-comment" data-writing="">
      <SpokenField label="Write a comment…" value={draft} onChange={write} maxLength={MAX_COMMENT_LENGTH} autoFocus
        onEnter={(words) => setReview((review) => saveComment(review, id, words))}
        onEscape={() => setReview((review) => saveComment(review, id, text))} />
      <button type="button" className="tiny primary" onClick={() => setReview((review) => saveComment(review, id))}>{text ? 'Save' : 'Add'}</button>
    </div>;
  }
  return <div className="plan-comment">
    <button type="button" className="plan-comment-text" title="Change this comment" onClick={() => write(text)}>{text}</button>
    {sent && <small data-edited={sent === text ? undefined : ''}>{sent === text ? 'Sent' : 'Edited'}</small>}
    <button type="button" className="plan-comment-delete" title="Delete this comment" onClick={() => setReview((review) => removeComment(review, id))}>
      <span aria-hidden="true">×</span><span className="sr-only">Delete this comment</span>
    </button>
  </div>;
}

function Line({ node, ...content }: { node?: Element }): ReactElement | null {
  const commenting = useContext(Commenting);
  if (!commenting || !node) return null;
  const { review, comment } = commenting;
  const Tag = node.tagName as 'p';
  const line = Number(node.properties.dataLine);
  return <>
    <div className="plan-line" data-changed={review.changed.has(line) ? '' : undefined}>
      <Tag {...content} />
      {review.changed.has(line) && <small>Changed</small>}
      <button type="button" title="Comment on this line" onClick={() => comment(wholeLine(review.lines, line))}>
        <CommentIcon /><span className="sr-only">Comment on this line</span>
      </button>
    </div>
    {review.comments.filter(({ to }) => to.line === line).map((written) => <Comment key={written.id} comment={written} />)}
  </>;
}

const COMPONENTS: Components = { ...MARKDOWN_COMPONENTS, p: Line, h1: Line, h2: Line, h3: Line, h4: Line, h5: Line, h6: Line, pre: Line, table: Line };

const PlanText = memo(function PlanText({ source }: { source: string }): ReactElement {
  return <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={[numberLines]} components={COMPONENTS}>{source}</ReactMarkdown>;
});

export function PlanPanel({ plan, from, reviews, mediaUrl, onSubmit, onClose }: Props): ReactElement {
  const page = useRef<HTMLDivElement>(null);
  const [review, setReview] = useState(() => reviews.get(plan.id) ?? EMPTY_REVIEW);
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
    CSS.highlights.set(HIGHLIGHT, new Highlight(...comments.flatMap((comment) => anchorRange(root, comment))));
    return () => { CSS.highlights.delete(HIGHLIGHT); };
  }, [comments, lines]);

  useEffect(function watchSelection() {
    function select(): void { setSelected(page.current ? selectedWords(page.current) : undefined); }
    document.addEventListener('selectionchange', select);
    return () => document.removeEventListener('selectionchange', select);
  }, []);

  function comment({ from: start, to }: Anchor): void {
    document.getSelection()?.removeAllRanges();
    setReview((current) => ({ ...current, comments: [...current.comments, { id: crypto.randomUUID(), from: start, to, text: '', draft: '' }] }));
  }

  async function submit(approve: boolean, current = review): Promise<void> {
    const update = newsForClaude(current);
    if (sending || !current.file || (!approve && !update.length)) return;
    const saved = saveComments(current);
    setReview(saved);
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
    <div ref={page} className="plan-page md" onPointerDown={() => setSelected(undefined)}>
      <Commenting value={{ review, setReview, comment }}><PlanText source={source} /></Commenting>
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
