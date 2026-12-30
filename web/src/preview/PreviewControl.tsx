import type { ReactElement } from 'react';
import { PictureIcon } from '../icons.tsx';
import './previewControl.css';

export function PreviewControl({ fresh, onItsWay, onClick }: { fresh: number; onItsWay: boolean; onClick: () => void }): ReactElement {
  const label = ['Previews', fresh > 0 && `${fresh} new`, onItsWay && 'an answer on its way'].filter(Boolean).join(', ');
  return (
    // A press leaves the focus in the terminal, where it returns when the previews close.
    <button type="button" className="icon preview-control" title={label} aria-haspopup="dialog" onMouseDown={(event) => event.preventDefault()} onClick={onClick}>
      <PictureIcon />
      {fresh > 0 && <span className="preview-control-count" aria-hidden="true">{fresh}</span>}
      {onItsWay && <svg className="preview-control-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21V5M5 11.5l7-7 7 7" /></svg>}
      <span className="sr-only">{label}</span>
    </button>
  );
}
