import { useEffect, useMemo, useState, type Dispatch, type ReactElement, type RefObject, type SetStateAction } from 'react';
import { CommentCard } from '../comments/CommentCard.tsx';
import { saveComments } from '../comments/comments.ts';
import { nextNumber, type Pin, type Pins } from './pins.ts';
import { findSpot, readFrameMessage, readMark, type Mark, type Place } from './pinSpots.ts';
import './previewPins.css';

type Props = {
  // Holds the page. Pins go on whatever is marked data-pins in it.
  stage: RefObject<HTMLElement | null>;
  file: string;
  pins: Pins;
  setPins: Dispatch<SetStateAction<Pins>>;
};
type Places = ReadonlyMap<string, Place | undefined>;

const PICTURE_TIMEOUT_MS = 500;

function nextFrame(): Promise<unknown> {
  return new Promise((resolve) => { requestAnimationFrame(resolve); });
}

async function takePicture(area: Element): Promise<Blob | undefined> {
  async function take(): Promise<Blob | undefined> {
    // The first frame still has to draw the new pin.
    await nextFrame();
    await nextFrame();
    const { x, y, width, height } = area.getBoundingClientRect();
    const bytes = await window.joy?.takePicture?.({ x, y, width, height });
    return bytes?.length ? new Blob([bytes], { type: 'image/jpeg' }) : undefined;
  }
  const late = new Promise<undefined>((resolve) => { setTimeout(resolve, PICTURE_TIMEOUT_MS); });
  return Promise.race([take().catch(() => undefined), late]);
}

// The part of the preview the page is seen through. Black space around a picture belongs to it.
function windowOn(page: HTMLElement, stage: HTMLElement): DOMRect {
  if (page instanceof HTMLImageElement) return stage.getBoundingClientRect();
  return (page instanceof HTMLIFrameElement ? page : page.parentElement ?? page).getBoundingClientRect();
}

function isInside({ left, top }: Place, box: DOMRect): boolean {
  return left >= box.left && left <= box.right && top >= box.top && top <= box.bottom;
}

function samePlaces(first: Places, second: Places): boolean {
  return JSON.stringify([...first]) === JSON.stringify([...second]);
}

export function PreviewPins({ stage, file, pins, setPins }: Props): ReactElement {
  const [open, setOpen] = useState<string>();
  const [placed, setPlaced] = useState<string>();
  const [places, setPlaces] = useState<Places>(new Map());
  const shown = useMemo(() => pins.comments.filter((pin) => pin.file === file), [file, pins.comments]);

  useEffect(function followPage() {
    if (!stage.current) return undefined;
    const area: HTMLElement = stage.current;
    const findPage = (): HTMLElement | null => area.querySelector<HTMLElement>('[data-pins]');

    function show(page: HTMLElement, found: [string, Place | undefined][]): void {
      const box = area.getBoundingClientRect();
      const view = windowOn(page, area);
      const next = new Map(found.map(([id, place]) => [
        id, place && isInside(place, view) ? { left: Math.round(place.left - box.left), top: Math.round(place.top - box.top) } : undefined,
      ]));
      setPlaces((current) => samePlaces(current, next) ? current : next);
    }

    function measure(): void {
      const page = findPage();
      if (page instanceof HTMLIFrameElement) page.contentWindow?.postMessage({ joyPins: shown.map(({ id, spot }) => [id, spot]) }, '*');
      else if (page) show(page, shown.map(({ id, spot, view }) => [id, view === page.dataset.pins ? findSpot(page, spot) : undefined]));
      else setPlaces((current) => current.size ? new Map() : current);
    }

    function addPin(mark: Mark, view = ''): void {
      const id = crypto.randomUUID();
      setPins((current) => {
        const saved = saveComments(current);
        const number = nextNumber(saved.comments.filter((pin) => pin.file === file));
        return { ...saved, comments: [...saved.comments, { ...mark, id, file, number, view, text: '', draft: '' }] };
      });
      setOpen(id);
      setPlaced(id);
    }

    function click({ target, clientX: left, clientY: top }: MouseEvent): void {
      const page = findPage();
      if (!page || page instanceof HTMLIFrameElement || !(target instanceof Element) || !document.getSelection()?.isCollapsed) return;
      if (target.closest('a, button, input, .preview-pins') || !isInside({ left, top }, windowOn(page, area))) return;
      addPin(readMark(page, page.contains(target) ? target : page, { left, top }), page.dataset.pins);
    }

    function receive(event: MessageEvent<unknown>): void {
      const page = findPage();
      if (!(page instanceof HTMLIFrameElement)) return;
      const message = readFrameMessage(event, page);
      if (message?.ready) measure();
      const frame = page.getBoundingClientRect();
      if (message?.places) show(page, message.places.map(([id, place]) => [id, place && { left: place.left + frame.left, top: place.top + frame.top }]));
      if (message?.mark) addPin(message.mark);
    }

    measure();
    const size = new ResizeObserver(measure);
    size.observe(area);
    const content = new MutationObserver(measure);
    content.observe(area, { childList: true, subtree: true, attributeFilter: ['hidden', 'data-pins'] });
    area.addEventListener('click', click);
    area.addEventListener('scroll', measure, true);
    area.addEventListener('load', measure, true);
    window.addEventListener('message', receive);
    return () => {
      size.disconnect();
      content.disconnect();
      area.removeEventListener('click', click);
      area.removeEventListener('scroll', measure, true);
      area.removeEventListener('load', measure, true);
      window.removeEventListener('message', receive);
    };
  }, [file, setPins, shown, stage]);

  // The picture is taken before the box for the comment can cover the page.
  const ready = Boolean(placed && places.get(placed));
  useEffect(function photograph() {
    const area = stage.current;
    if (!placed || !ready || !area) return;
    const shows = new Map(shown.filter(({ id }) => places.get(id)).map(({ id, number }) => [id, number]));
    void takePicture(area).then((picture) => {
      setPins((current) => ({ ...current, comments: current.comments.map((pin) => pin.id === placed ? { ...pin, picture, shows } : pin) }));
      setPlaced((current) => current === placed ? undefined : current);
    });
  }, [placed, ready]);

  function openPin(pin: Pin): void {
    setPins(saveComments);
    setOpen(open === pin.id ? undefined : pin.id);
  }

  const written = shown.find(({ id }) => id === open);
  const place = written && places.get(written.id);
  const area = stage.current;
  return <div className="preview-pins">
    {shown.map((pin) => {
      const at = places.get(pin.id);
      return at && <button key={pin.id} type="button" className="preview-pin" style={at} title={pin.text} aria-expanded={pin.id === open} onClick={() => openPin(pin)}>
        <span className="sr-only">Comment </span>{pin.number}
      </button>;
    })}
    {written && place && area && <div className="preview-pin-card" data-waiting={placed ? '' : undefined} style={{
      ...(place.left > area.clientWidth / 2 ? { right: area.clientWidth - place.left + 8 } : { left: place.left + 32 }),
      ...(place.top > area.clientHeight / 2 ? { bottom: area.clientHeight - place.top } : { top: Math.max(6, place.top - 26) }),
    }}>
      <CommentCard comment={written} onChange={setPins} onDone={() => setOpen(undefined)} />
    </div>}
  </div>;
}
