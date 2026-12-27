import type { ReactElement } from 'react';
import { PictureIcon } from '../icons.tsx';
import './previewControl.css';

export function PreviewControl({ fresh, onItsWay, onClick, expanded = false }: { fresh: number; onItsWay: boolean; onClick: () => void; expanded?: boolean }): ReactElement {
  const label = ['Previews', fresh > 0 && `${fresh} new`, onItsWay && 'an answer on its way'].filter(Boolean).join(', ');
  return (
    <button type="button" className={`icon preview-control${expanded ? ' app-utility' : ''}`} title={label} aria-haspopup="dialog" onClick={onClick}>
      <PictureIcon />
      {expanded && <span className="app-utility-label" aria-hidden="true">Previews</span>}
      {(fresh > 0 || onItsWay) && <span className="preview-control-count" data-on-its-way={onItsWay ? '' : undefined} aria-hidden="true">{fresh || ''}</span>}
      <span className="sr-only">{label}</span>
    </button>
  );
}
