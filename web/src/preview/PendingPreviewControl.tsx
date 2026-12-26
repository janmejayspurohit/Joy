import type { ReactElement } from 'react';
import './pendingPreviewControl.css';

export function PendingPreviewControl({ count, onClick, expanded = false }: { count: number; onClick: () => void; expanded?: boolean }): ReactElement | null {
  if (count <= 0) return null;
  const label = count === 1 ? '1 pending preview' : `${count} pending previews`;
  return (
    <button type="button" className={`icon pending-preview-control${expanded ? ' app-utility' : ''}`} title={label} onClick={onClick}>
      <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {expanded ? <path d="M6 5h12l4 8v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5l4-8ZM2 13h6l2 3h4l2-3h6" /> : <>
          <rect x="4" y="5" width="16" height="14" rx="2" />
          <path d="m4 16 4-4 4 4 3-3 5 5M13 9h2" />
        </>}
      </svg>
      {expanded && <span className="app-utility-label">Previews</span>}
      <span className="pending-preview-count" aria-hidden="true">{count}</span>
      <span className="sr-only">{expanded ? `, ${count} pending` : label}</span>
    </button>
  );
}
