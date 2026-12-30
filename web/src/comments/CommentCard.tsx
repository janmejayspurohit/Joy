import type { ReactElement } from 'react';
import { BinIcon } from '../icons.tsx';
import { SpokenField } from '../voice/SpokenField.tsx';
import { removeComment, saveComment, writeComment, type Comment, type Comments } from './comments.ts';
import './commentCard.css';

type Props = {
  comment: Comment;
  onChange: (change: <C extends Comments>(all: C) => C) => void;
  // After the comment was saved, left as it was or deleted.
  onDone?: () => void;
};

export const MAX_COMMENT_LENGTH = 1000;

export function CommentCard({ comment: { id, text, draft, sent }, onChange, onDone }: Props): ReactElement {
  function finish(change: <C extends Comments>(all: C) => C): void {
    onChange(change);
    onDone?.();
  }

  if (draft !== undefined) {
    return <div className="comment-card" data-writing="">
      <SpokenField label="Write a comment…" value={draft} onChange={(words) => onChange((all) => writeComment(all, id, words))} maxLength={MAX_COMMENT_LENGTH} autoFocus
        onEnter={(words) => finish((all) => saveComment(all, id, words))} onEscape={() => finish((all) => saveComment(all, id, text))}>
        <button type="button" className="tiny primary" onClick={() => finish((all) => saveComment(all, id))}>{text ? 'Save' : 'Add'}</button>
      </SpokenField>
    </div>;
  }
  return <div className="comment-card">
    <button type="button" className="comment-text" title="Change this comment" onClick={() => onChange((all) => writeComment(all, id, text))}>{text}</button>
    {sent && <small data-edited={sent === text ? undefined : ''}>{sent === text ? 'Sent' : 'Edited'}</small>}
    <button type="button" className="comment-delete" title="Delete this comment" onClick={() => finish((all) => removeComment(all, id))}>
      <BinIcon /><span className="sr-only">Delete this comment</span>
    </button>
  </div>;
}
