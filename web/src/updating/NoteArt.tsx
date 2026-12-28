import type { ReactElement } from 'react';
import type { Note } from '../../../core/releases.ts';
import { APP_ICONS } from '../appIcons.ts';

const VOICE_BARS = Array.from({ length: 13 }, (_, index) => ({ animationDelay: `-${index * 37 % 90 / 100}s`, animationDuration: `${0.55 + index * 29 % 50 / 100}s` }));

const ART: Record<NonNullable<Note['art']>, () => ReactElement> = {
  icons: () => <>{Object.values(APP_ICONS).map(({ label, image }) => <img key={label} src={image} alt="" />)}</>,
  spaces: () => <><kbd>space</kbd><span className="note-voice">{VOICE_BARS.map((style, index) => <i key={index} style={style} />)}</span></>,
  key: () => <>
    <svg viewBox="0 0 60 48" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><circle cx="16" cy="24" r="10" /><path d="M26 24h28M46 24v9M53 24v7" /></svg>
    <b>No key needed</b>
  </>,
};

export function NoteArt({ art }: { art: NonNullable<Note['art']> }): ReactElement {
  return <div className="note-art" data-art={art} aria-hidden="true">{ART[art]()}</div>;
}
