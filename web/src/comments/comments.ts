// While a comment is being written its words are in draft. Sent holds what Claude has already been told.
export type Comment = { id: string; text: string; draft?: string; sent?: string };
// Removed holds the comments Claude was told about that are gone since.
export type Comments = { comments: Comment[]; removed: string[] };

export function removeComment<C extends Comments>(all: C, id: string): C {
  const gone = all.comments.find((comment) => comment.id === id);
  return {
    ...all, comments: all.comments.filter((comment) => comment !== gone),
    removed: gone?.sent ? [...all.removed, gone.sent] : all.removed,
  };
}

export function writeComment<C extends Comments>(all: C, id: string, draft: string): C {
  return { ...all, comments: all.comments.map((comment) => comment.id === id ? { ...comment, draft } : comment) };
}

// Finishes a comment that was being written. Without words it goes away.
export function saveComment<C extends Comments>(all: C, id: string, words?: string): C {
  const comment = all.comments.find((candidate) => candidate.id === id);
  if (!comment) return all;
  const text = (words ?? comment.draft ?? comment.text).trim();
  if (!text) return removeComment(all, id);
  return { ...all, comments: all.comments.map((candidate) => candidate === comment ? { ...comment, text, draft: undefined } : candidate) };
}

export function saveComments<C extends Comments>(all: C): C {
  return all.comments.reduce((saved, { id }) => saveComment(saved, id), all);
}

export function markCommentsSent<C extends Comments>(all: C): C {
  return { ...all, removed: [], comments: all.comments.map((comment) => ({ ...comment, sent: comment.text })) };
}

function words({ text, draft }: Comment): string {
  return (draft ?? text).trim();
}

export function unsentComments<C extends Comment>(comments: readonly C[]): C[] {
  return comments.filter((comment) => words(comment) && words(comment) !== comment.sent);
}

export function tellComment(about: string, comment: Comment): string {
  return `${about}${comment.sent ? `, instead of “${comment.sent}”` : ''}: ${words(comment)}`;
}

export function tellRemoved(removed: readonly string[]): string[] {
  return removed.map((text) => `I took back my comment “${text}”`);
}
