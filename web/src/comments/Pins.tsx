import type { ReactElement } from 'react';
import { CloseButton } from '../preview/CloseButton.tsx';
import { CommentCard } from './CommentCard.tsx';
import type { Comment, Comments } from './comments.ts';
import './pins.css';

export type Place = { left: number; top: number };
export type Places = ReadonlyMap<string, Place | undefined>;

type Props = {
  comments: readonly (Comment & { number: number })[];
  // Where the point of each pin is in the area. A comment without a place has no pin.
  places: Places;
  area: HTMLElement | null;
  scrolls?: boolean;
  open: string | undefined;
  // The open comment is not shown yet.
  waiting?: boolean;
  onOpen: (id: string | undefined) => void;
  onChange: (change: <C extends Comments>(all: C) => C) => void;
};

const CARD_WIDTH = 288;
// The close button reaches over the corner of the card.
const EDGE = 13;

export function samePlaces(first: Places, second: Places): boolean {
  return JSON.stringify([...first]) === JSON.stringify([...second]);
}

function besidePin({ left, top }: Place, area: HTMLElement, scrolls: boolean): { left: number; top?: number; bottom?: number } {
  const wanted = left > area.clientWidth / 2 ? left - CARD_WIDTH - 8 : left + 38;
  const fitting = Math.max(EDGE, Math.min(wanted, area.clientWidth - CARD_WIDTH - EDGE));
  // Without room beside the pin, it goes below.
  if (fitting !== wanted && fitting < left + 26 && fitting + CARD_WIDTH > left) return { left: fitting, top: top + EDGE };
  if (!scrolls && top > area.clientHeight / 2) return { left: fitting, bottom: area.clientHeight - top };
  return { left: fitting, top: Math.max(EDGE, top - 32) };
}

export function Pins({ comments, places, area, scrolls = false, open, waiting = false, onOpen, onChange }: Props): ReactElement {
  const written = comments.find(({ id }) => id === open);
  const place = written && places.get(written.id);

  // The cursor goes on to the answer below, so that Enter sends everything.
  function close(): void {
    onOpen(undefined);
    area?.closest('dialog, aside')?.querySelector<HTMLElement>('footer .composer-field')?.focus({ preventScroll: true });
  }

  return <div className="comment-pins">
    {comments.map(({ id, number, text }) => {
      const at = places.get(id);
      return at && <button key={id} type="button" className="comment-pin" style={at} title={text} aria-expanded={id === open} onClick={() => (id === open ? close() : onOpen(id))}>
        <span className="sr-only">Comment </span><b>{number}</b><i />
      </button>;
    })}
    {written && place && area && <div key={written.id} className="comment-pin-card" data-waiting={waiting ? '' : undefined} style={{ inlineSize: CARD_WIDTH, ...besidePin(place, area, scrolls) }}>
      <CommentCard comment={written} onChange={onChange} onDone={close} />
      <CloseButton onClick={close} />
    </div>}
  </div>;
}
