import { changedLines, moveAnchor, quote, type Anchor } from './planLines.ts';

// While a comment is being written its words are in draft. Sent holds what Claude has already been told.
export type PlanComment = Anchor & { id: string; text: string; draft?: string; sent?: string };
export type PlanReview = {
  // The version of the plan that is shown.
  file?: string;
  source: string;
  lines: string[];
  changed: ReadonlySet<number>;
  comments: PlanComment[];
  // Comments Claude was told about that are gone since.
  removed: string[];
  note: string;
  noteSent: string;
};

export const EMPTY_REVIEW: PlanReview = { source: '', lines: [], changed: new Set(), comments: [], removed: [], note: '', noteSent: '' };

export function showLines(review: PlanReview, lines: string[]): PlanReview {
  const { lines: before, comments } = review;
  if (!before.length) return { ...review, lines };
  if (lines.length === before.length && lines.every((text, line) => text === before[line])) return review;
  return {
    ...review, lines, changed: changedLines(before, lines),
    comments: lines.length ? comments.map((comment) => ({ ...comment, ...moveAnchor(comment, before, lines) })) : [],
  };
}

export function removeComment(review: PlanReview, id: string): PlanReview {
  const gone = review.comments.find((comment) => comment.id === id);
  return {
    ...review, comments: review.comments.filter((comment) => comment !== gone),
    removed: gone?.sent ? [...review.removed, gone.sent] : review.removed,
  };
}

// Finishes a comment that was being written. Without words it goes away.
export function saveComment(review: PlanReview, id: string, words?: string): PlanReview {
  const comment = review.comments.find((candidate) => candidate.id === id);
  if (!comment) return review;
  const text = (words ?? comment.draft ?? comment.text).trim();
  if (!text) return removeComment(review, id);
  return { ...review, comments: review.comments.map((candidate) => candidate === comment ? { ...comment, text, draft: undefined } : candidate) };
}

export function saveComments(review: PlanReview): PlanReview {
  return review.comments.reduce((saved, { id }) => saveComment(saved, id), review);
}

export function newsForClaude({ lines, comments, removed, note, noteSent }: PlanReview): string[] {
  const words = note.trim();
  return [
    ...comments.filter(({ text, draft, sent }) => (draft ?? text).trim() && (draft ?? text).trim() !== sent).map((comment) => {
      const instead = comment.sent ? `, instead of “${comment.sent}”` : '';
      return `On “${quote(lines, comment)}”${instead}: ${(comment.draft ?? comment.text).trim()}`;
    }),
    ...removed.map((text) => `I took back my comment “${text}”`),
    ...(words && words !== noteSent ? [words] : []),
  ];
}

export function markSent(review: PlanReview): PlanReview {
  return {
    ...review, removed: [], noteSent: review.note.trim(),
    comments: review.comments.map((comment) => ({ ...comment, sent: comment.text })),
  };
}
