import type { ReactElement } from 'react';
import { PictureIcon } from '../icons.tsx';
import './previewControl.css';

export function PreviewControl({ fresh, onClick, expanded = false }: { fresh: number; onClick: () => void; expanded?: boolean }): ReactElement {
  const label = fresh ? `Previews, ${fresh} new` : 'Previews';
  return (
    <button type="button" className={`icon preview-control${expanded ? ' app-utility' : ''}`} title={label} aria-haspopup="dialog" onClick={onClick}>
      <PictureIcon />
      {expanded && <span className="app-utility-label" aria-hidden="true">Previews</span>}
      {fresh > 0 && <span className="preview-control-count" aria-hidden="true">{fresh}</span>}
      <span className="sr-only">{label}</span>
    </button>
  );
}
