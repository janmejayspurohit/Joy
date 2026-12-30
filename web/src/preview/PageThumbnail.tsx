import { useEffect, useRef, useState, type ReactElement } from 'react';
import { readSource, sealPage } from './htmlPage.ts';

// After a moment the page stands still, so a list full of moving pages costs nothing. The first page can start
// before it has a size, so each one measures itself again just before.
const FREEZE = `setTimeout(() => {
  dispatchEvent(new Event('resize'));
  const last = setTimeout(() => {});
  window.requestAnimationFrame = window.setTimeout = window.setInterval = () => 0;
  for (let id = 1; id <= last; id += 1) clearTimeout(id);
  document.getAnimations().forEach((animation) => animation.pause());
}, 1500);`;

// The real page, made small. It loads when it is first scrolled into view.
export function PageThumbnail({ src }: { src: string }): ReactElement {
  const box = useRef<HTMLSpanElement>(null);
  const [page, setPage] = useState<string>();
  useEffect(function loadInView() {
    const abort = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      readSource(src, abort.signal).then((source) => setPage(sealPage(source, FREEZE, 'html{overflow:hidden}')), () => undefined);
    });
    if (box.current) observer.observe(box.current);
    return function cancel(): void {
      observer.disconnect();
      abort.abort();
    };
  }, [src]);
  return <span ref={box} className="page-thumbnail" inert>
    {page && <iframe title="" tabIndex={-1} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={page} onLoad={({ currentTarget }) => { currentTarget.dataset.loaded = ''; }} />}
  </span>;
}
