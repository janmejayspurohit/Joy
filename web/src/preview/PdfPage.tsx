import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { AnnotationMode, GlobalWorkerOptions, PasswordException, getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './pdfPage.css';

GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_CANVAS_EDGE = 2048;
const MAX_CANVAS_PIXELS = 4_194_304;
const MAX_IMAGE_PIXELS = 20_000_000;

type PdfSource = { src: string; name: string };
type PdfState = { document: PDFDocumentProxy } | { error: string };

export function PdfPage({ src, name }: PdfSource): ReactElement {
  return <PdfDocument key={src} src={src} name={name} />;
}

function PdfDocument({ src, name }: PdfSource): ReactElement {
  const [state, setState] = useState<PdfState>();

  useEffect(function load() {
    let active = true;
    let loading: PDFDocumentLoadingTask | undefined;

    async function read(): Promise<void> {
      try {
        loading = getDocument({
          url: src,
          enableXfa: false,
          useWasm: false,
          useWorkerFetch: false,
          maxImageSize: MAX_IMAGE_PIXELS,
          canvasMaxAreaInBytes: MAX_CANVAS_PIXELS * 4,
        });
        const document = await loading.promise;
        if (active) setState({ document });
      } catch (error) {
        if (!active) return;
        const message = error instanceof PasswordException ? 'This PDF requires a password.' : 'Joy could not open this PDF.';
        setState({ error: message });
      }
    }

    void read();
    return function unload(): void {
      active = false;
      void loading?.destroy().catch(function report(): void { console.warn('Joy could not release the PDF viewer.'); });
    };
  }, [src]);

  if (!state) return <p role="status">Loading PDF…</p>;
  if ('error' in state) return <p role="status">{state.error}</p>;
  return <PdfPages document={state.document} name={name} />;
}

function PdfPages({ document, name }: { document: PDFDocumentProxy; name: string }): ReactElement {
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);

  useEffect(function observeWidth() {
    const viewport = scroll.current;
    if (!viewport) return undefined;
    const observer = new ResizeObserver(function resize([entry]): void {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(viewport);
    return function stop(): void { observer.disconnect(); };
  }, []);

  function changePage(offset: number): void {
    setPage((current) => Math.max(1, Math.min(document.numPages, current + offset)));
    scroll.current?.scrollTo(0, 0);
  }

  return (
    <div className="preview-pdf">
      <div className="preview-pdf-controls">
        <button type="button" disabled={page === 1} onClick={() => changePage(-1)}>Previous page</button>
        <output>Page {page} of {document.numPages}</output>
        <button type="button" disabled={page === document.numPages} onClick={() => changePage(1)}>Next page</button>
      </div>
      <div className="preview-pdf-scroll" ref={scroll}>
        {width > 0 && <PdfCanvas key={`${page}:${width}`} document={document} page={page} width={width} name={name} />}
      </div>
    </div>
  );
}

function PdfCanvas({ document, page, width, name }: { document: PDFDocumentProxy; page: number; width: number; name: string }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useId();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(function render() {
    const surface = canvas.current;
    if (!surface) return undefined;
    let active = true;
    let drawing: RenderTask | undefined;

    async function draw(target: HTMLCanvasElement): Promise<void> {
      try {
        const sheet = await document.getPage(page);
        if (!active) return;
        const natural = sheet.getViewport({ scale: 1 });
        const scale = Math.min(
          width * Math.min(window.devicePixelRatio, 2) / natural.width,
          MAX_CANVAS_EDGE / Math.max(natural.width, natural.height),
          Math.sqrt(MAX_CANVAS_PIXELS / (natural.width * natural.height)),
        );
        const viewport = sheet.getViewport({ scale });
        if (!(viewport.width > 0 && viewport.height > 0)) throw new Error('Invalid PDF page size.');
        target.width = Math.max(1, Math.floor(viewport.width));
        target.height = Math.max(1, Math.floor(viewport.height));
        drawing = sheet.render({ canvas: target, viewport, annotationMode: AnnotationMode.DISABLE });
        await drawing.promise;
        if (active) setStatus('ready');
      } catch {
        if (active) setStatus('error');
      }
    }

    void draw(surface);
    return function cancel(): void {
      active = false;
      drawing?.cancel();
    };
  }, [document, page, width]);

  return (
    <>
      {status !== 'ready' && <p role="status">{status === 'error' ? 'Joy could not display this page.' : 'Loading page…'}</p>}
      <span className="sr-only" id={label}>{name}, page {page}</span>
      <canvas ref={canvas} data-pins={page} hidden={status !== 'ready'} role="img" aria-labelledby={label} />
    </>
  );
}
