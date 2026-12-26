import type { ReactElement } from 'react';
import './closeButton.css';

export function CloseButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }): ReactElement {
  return <button type="button" className="preview-close" title="Close" onClick={onClick} aria-disabled={disabled || undefined}>
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
    <span className="sr-only">Close</span>
  </button>;
}
