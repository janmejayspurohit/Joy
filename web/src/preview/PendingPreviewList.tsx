import { useId, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { PreviewGallery } from '../../../core/preview.ts';
import './pendingPreviewList.css';

type Props = {
  previews: PreviewGallery[];
  onOpen: (id: string) => void;
  onClose: () => void;
};

export function PendingPreviewList({ previews, onOpen, onClose }: Props): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useLayoutEffect(function open() {
    const element = dialog.current;
    if (!element) return undefined;
    const previous = document.activeElement;
    element.showModal();
    return function restoreFocus(): void {
      element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return <dialog ref={dialog} className="pending-preview-list" aria-labelledby={title}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section>
      <header>
        <h2 id={title}>Pending previews</h2>
        <button type="button" className="tiny" onClick={onClose}>Close</button>
      </header>
      <ul>{previews.map((preview) => <li key={preview.id}>
        <button type="button" onClick={() => onOpen(preview.id)}>
          <span>{preview.files[0].name}</span>
          {preview.files.length > 1 && <small>{preview.files.length} files</small>}
        </button>
      </li>)}</ul>
    </section>
  </dialog>;
}
