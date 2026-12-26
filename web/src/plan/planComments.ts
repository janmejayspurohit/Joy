import { markCommentsSent, tellComment, tellRemoved, unsentComments, type Comment } from '../comments/comments.ts';
import { changedLines, moveAnchor, quote, type Anchor } from './planLines.ts';

// Spot is where on the line the click was. Without one, the comment is about marked words.
export type PlanComment = Anchor & Comment & { number: number; spot?: { x: number; y: number } };
export type PlanReview = {
  // The version of the plan that is shown.
  file?: string;
  source: string;
  lines: string[];
  changed: ReadonlySet<number>;
  comments: PlanComment[];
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

export function newsForClaude({ lines, comments, removed, note, noteSent }: PlanReview): string[] {
  const words = note.trim();
  return [
    ...unsentComments(comments).map((comment) => tellComment(`On “${quote(lines, comment)}”`, comment)),
    ...tellRemoved(removed),
    ...(words && words !== noteSent ? [words] : []),
  ];
}

export function markSent(review: PlanReview): PlanReview {
  return { ...markCommentsSent(review), noteSent: review.note.trim() };
}
