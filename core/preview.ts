import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, constants, lstatSync, unlinkSync } from 'node:fs';
import { mkdtemp, open, realpath, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createConnection, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { UI_ORIGIN } from './origin.ts';
import { identifyPreviewDocument, MAX_DOCX_BYTES, MAX_MARKDOWN_BYTES, renderWordPreview, type PreviewDocumentKind } from './previewDocuments.ts';
import { isPlan, MAX_IMAGE_BYTES, MAX_IMAGES, MAX_PIN_PICTURES } from './previewLimits.ts';

export type PreviewKind = 'image' | 'animation' | 'pdf' | 'video' | 'html' | PreviewDocumentKind;
export type PreviewFile = { id: string; name: string; kind: PreviewKind; title?: string };
type PreviewWords = { images?: string[]; comments?: string[] };
export type PreviewResult = PreviewWords & (
  | { status: 'selected'; files: { position: number; name: string }[]; feedback?: string }
  | { status: 'feedback'; feedback: string }
);
export type PreviewSelection = { status: 'pending' | 'unavailable' } | PreviewResult;
export type StoredAnswer = { time: number; result: PreviewResult };
// Its answers are kept newest first.
export type PreviewGallery = { id: string; files: PreviewFile[]; opened: number; version?: number; terminal?: string; seen?: true; answers?: StoredAnswer[]; onItsWay?: true };
// A busy chat gets the answer later, when "arrived" resolves.
type Delivery = { arrived: Promise<void> };
export type PreviewAnswer = (result: PreviewResult, gallery: PreviewGallery) => void | Delivery | Promise<void | Delivery>;
// Who opened a preview: the process that runs the chat, or its name on another Mac, the terminal it runs in, and how to send it the answer.
export type PreviewOwner = { pid?: number; remote?: string; terminal?: string; answer?: PreviewAnswer };

type Media = { kind: PreviewKind; mime: string };
type FileStamp = { dev: number; ino: number; size: number; ctimeMs: number };
type Asset = Media & FileStamp & { path: string; expires: number };
type Range = { start: number; end: number };
type Submission = { ids: ReadonlySet<string>; feedback: string; images: string; comments: string };
type FeedbackImage = { data: Buffer; extension: string };
type Preview = {
  gallery: PreviewGallery;
  expires: number;
  chat?: number | string;
  answer?: PreviewAnswer;
  sending?: { submission: Submission; done: Promise<boolean> };
  waiting: Set<AnswerListener>;
};
type AnswerListener = (selection: PreviewSelection) => void;

const MAX_FILES = 12;
const MAX_PREVIEWS = 100;
const MAX_REQUEST_BYTES = 32 * 1024;
const MAX_FEEDBACK_LENGTH = 20_000;
const MAX_CONNECTIONS = 2 * MAX_PREVIEWS;
// For a preview whose chat is unknown. Any other lasts as long as its chat.
const MAX_ASSET_AGE_MS = 12 * 60 * 60_000;
export const PREVIEW_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const OPEN_ASSET = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const MAX_BYTES: Record<PreviewKind, number> = {
  image: 10 * 1024 ** 2, animation: 24 * 1024 ** 2, pdf: 64 * 1024 ** 2,
  video: 256 * 1024 ** 2, html: 8 * 1024 ** 2, markdown: MAX_MARKDOWN_BYTES, document: MAX_DOCX_BYTES,
};
const PAGE_TITLE = /<title[^>]*>([^<]+)/i;
const SVG_START = /^(?:\s|<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->)*<svg(?=[\s>])/i;

function thumbnailType(head: Buffer): Media | undefined {
  const magic = head.toString('latin1', 0, 12);
  if (magic.startsWith('\x89PNG\r\n\x1a\n')) {
    for (let offset = 8; offset + 8 <= head.length;) {
      const chunk = head.toString('ascii', offset + 4, offset + 8);
      if (chunk === 'acTL') return { kind: 'animation', mime: 'image/png' };
      if (chunk === 'IDAT') break;
      offset += head.readUInt32BE(offset) + 12;
    }
    return { kind: 'image', mime: 'image/png' };
  }
  if (magic.startsWith('\xff\xd8\xff')) return { kind: 'image', mime: 'image/jpeg' };
  if (/^GIF8[79]a/.test(magic)) return { kind: 'animation', mime: 'image/gif' };
  if (magic.startsWith('RIFF') && magic.endsWith('WEBP')) {
    const animated = head.toString('ascii', 12, 16) === 'VP8X' && Boolean(head[20] & 2);
    return { kind: animated ? 'animation' : 'image', mime: 'image/webp' };
  }
  return undefined;
}

function identify(path: string, head: Buffer): Media | undefined {
  const document = identifyPreviewDocument(path, head);
  if (document || head.length < 4) return document;
  const thumbnail = thumbnailType(head);
  if (thumbnail) return thumbnail;
  if (head.toString('ascii', 0, 5) === '%PDF-') return { kind: 'pdf', mime: 'application/pdf' };
  const extension = extname(path).toLowerCase();
  const text = head.toString('utf8').trimStart();
  if (extension === '.svg' && SVG_START.test(text)) return { kind: 'image', mime: 'image/svg+xml' };
  if ((extension === '.html' || extension === '.htm') && /^</.test(text) && !text.includes('\0')) {
    return { kind: 'html', mime: 'text/html; charset=utf-8' };
  }
  if (extension === '.webm' && head.readUInt32BE(0) === 0x1a45dfa3) return { kind: 'video', mime: 'video/webm' };
  const atom = head.toString('ascii', 4, 8);
  if (extension === '.mp4' && atom === 'ftyp') return { kind: 'video', mime: 'video/mp4' };
  if (extension === '.mov' && ['ftyp', 'wide', 'free', 'moov', 'mdat'].includes(atom)) {
    return { kind: 'video', mime: 'video/quicktime' };
  }
  return undefined;
}

function readImages(encoded: readonly unknown[]): FeedbackImage[] | undefined {
  if (encoded.length > MAX_IMAGES + MAX_PIN_PICTURES) return undefined;
  const images = encoded.flatMap((value) => {
    const data = Buffer.from(typeof value === 'string' ? value : '', 'base64');
    const type = data.length < 12 ? undefined : thumbnailType(data);
    return type ? [{ data, extension: type.mime.replace('image/', '') }] : [];
  });
  const size = images.reduce((total, { data }) => total + data.length, 0);
  return images.length === encoded.length && size <= MAX_IMAGE_BYTES ? images : undefined;
}

// macOS clears this folder by itself.
export function feedbackFolder(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'joy-feedback-'));
}

// The answer goes to a program in a terminal, which can only be given paths.
async function saveImages(images: readonly FeedbackImage[]): Promise<string[]> {
  const folder = await feedbackFolder();
  return Promise.all(images.map(async ({ data, extension }, index) => {
    const path = join(folder, `image-${index + 1}.${extension}`);
    await writeFile(path, data, { mode: 0o600 });
    return path;
  }));
}

function requestedRange(header: string, size: number): Range | undefined {
  const matches = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!matches || (!matches[1] && !matches[2])) return undefined;
  const first = matches[1] ? Number(matches[1]) : undefined;
  const last = matches[2] ? Number(matches[2]) : undefined;
  if (first === undefined) {
    if (!last || !Number.isSafeInteger(last)) return undefined;
    return { start: Math.max(0, size - last), end: size - 1 };
  }
  const end = last === undefined ? size - 1 : Math.min(last, size - 1);
  if (!Number.isSafeInteger(first) || (last !== undefined && !Number.isSafeInteger(last)) || first > end) return undefined;
  return { start: first, end };
}

function sameFile(first: FileStamp, second: FileStamp): boolean {
  return first.dev === second.dev && first.ino === second.ino && first.size === second.size && first.ctimeMs === second.ctimeMs;
}

function sameSubmission(first: Submission, second: Submission): boolean {
  return first.feedback === second.feedback && first.comments === second.comments && first.images === second.images && first.ids.size === second.ids.size
    && [...first.ids].every(id => second.ids.has(id));
}

export class PreviewRegistry {
  #assets = new Map<string, Asset>();
  #previews = new Map<string, Preview>();
  #chats = new Map<number, ChildProcess>();
  #changeListeners = new Set<() => void>();
  #expiryTimer?: ReturnType<typeof setTimeout>;
  readonly #roots: readonly string[];
  readonly #onChatEnd?: (pid: number) => void;

  constructor(roots: readonly string[], onChatEnd?: (pid: number) => void) {
    this.#roots = roots;
    this.#onChatEnd = onChatEnd;
  }

  // Newest first.
  all(): PreviewGallery[] {
    this.#prune();
    return [...this.#previews.values()].reverse().map(({ gallery }) => gallery);
  }

  onChange(listener: () => void): () => void {
    this.#changeListeners.add(listener);
    this.#scheduleExpiry();
    return () => {
      this.#changeListeners.delete(listener);
      this.#scheduleExpiry();
    };
  }

  markSeen(id: string): void {
    const preview = this.#previews.get(id);
    if (preview) preview.gallery = { ...preview.gallery, seen: true };
  }

  selection(id: string): PreviewSelection {
    this.#prune();
    const preview = this.#previews.get(id);
    if (!preview) return { status: 'unavailable' };
    return preview.gallery.answers?.[0].result ?? { status: 'pending' };
  }

  // Calls back once, when the preview has an answer or is gone.
  whenAnswered(id: string, heard: AnswerListener): () => void {
    const selection = this.selection(id);
    const preview = this.#previews.get(id);
    if (!preview || preview.answer || selection.status !== 'pending') {
      heard(selection);
      return () => undefined;
    }
    preview.waiting.add(heard);
    return () => { preview.waiting.delete(heard); };
  }

  // Lets go of the chats it was watching.
  close(): void {
    this.#chats.forEach(watcher => watcher.kill());
  }

  async select(id: string, fileIds: readonly unknown[], rawFeedback?: unknown, rawImages: unknown = [], rawComments: unknown = []): Promise<boolean> {
    if (fileIds.length > MAX_FILES) return false;
    if (rawFeedback !== undefined && (typeof rawFeedback !== 'string' || rawFeedback.length > MAX_FEEDBACK_LENGTH)) return false;
    const feedback = typeof rawFeedback === 'string' ? rawFeedback.trim() : '';
    if (!Array.isArray(rawComments) || !rawComments.every((comment) => typeof comment === 'string')) return false;
    const comments: string[] = rawComments;
    if (comments.join('').length > MAX_FEEDBACK_LENGTH) return false;
    const ids = new Set(fileIds.filter((value): value is string => typeof value === 'string'));
    const images = Array.isArray(rawImages) ? readImages(rawImages) : undefined;
    if (!images || ids.size !== fileIds.length || (!ids.size && !feedback && !images.length && !comments.length)) return false;
    const digest = createHash('sha256');
    images.forEach(({ data }) => digest.update(`${data.length}:`).update(data));
    const submission = { ids, feedback, images: digest.digest('hex'), comments: comments.join('\n') };
    this.#prune();
    const current = this.#previews.get(id);
    if (!current) return false;
    if (current.sending) return sameSubmission(current.sending.submission, submission) && current.sending.done;

    const files = current.gallery.files.flatMap(({ id: fileId, name }, index) => ids.has(fileId) ? [{ position: index + 1, name }] : []);
    if (files.length !== ids.size) return false;
    const done = Promise.resolve().then(async () => {
      const paths = images.length ? await saveImages(images) : [];
      const attached = { ...(paths.length ? { images: paths } : {}), ...(comments.length ? { comments } : {}) };
      const result: PreviewResult = files.length
        ? { status: 'selected', files, ...(feedback ? { feedback } : {}), ...attached }
        : { status: 'feedback', feedback, ...attached };
      const delivery = await current.answer?.(result, current.gallery);
      current.gallery = { ...current.gallery, seen: true, answers: [{ time: Date.now(), result }, ...current.gallery.answers ?? []] };
      if (delivery) void this.#follow(current, delivery);
      this.#tell(current, result);
      return true;
    }).finally(() => {
      current.sending = undefined;
      this.#prune();
      this.#scheduleExpiry();
    });
    current.sending = { submission, done };
    return done;
  }

  async #follow(preview: Preview, { arrived }: Delivery): Promise<void> {
    preview.gallery = { ...preview.gallery, onItsWay: true };
    await arrived;
    preview.gallery = { ...preview.gallery, onItsWay: undefined };
    this.#changed();
  }

  #changed(): void {
    this.#changeListeners.forEach(listener => listener());
  }

  #tell({ waiting }: Preview, selection: PreviewSelection): void {
    waiting.forEach(heard => heard(selection));
    waiting.clear();
  }

  #remove(previews: readonly Preview[]): void {
    if (!previews.length) return;
    previews.forEach((preview) => {
      this.#previews.delete(preview.gallery.id);
      preview.gallery.files.forEach(file => this.#assets.delete(file.id));
      this.#tell(preview, { status: 'unavailable' });
    });
    this.#scheduleExpiry();
    this.#changed();
  }

  #prune(): void {
    const now = Date.now();
    this.#remove([...this.#previews.values()].filter(({ expires, sending }) => expires <= now && !sending));
  }

  #scheduleExpiry(): void {
    clearTimeout(this.#expiryTimer);
    this.#expiryTimer = undefined;
    if (!this.#changeListeners.size) return;
    let deadline = Infinity;
    this.#previews.forEach(entry => { if (!entry.sending) deadline = Math.min(deadline, entry.expires); });
    if (!Number.isFinite(deadline)) return;
    this.#expiryTimer = setTimeout(() => {
      this.#expiryTimer = undefined;
      this.#prune();
      if (!this.#expiryTimer) this.#scheduleExpiry();
    }, Math.max(1, deadline - Date.now())).unref();
  }

  // macOS ends caffeinate -w together with the process it names, so nothing has to poll. With -m it never keeps the Mac awake.
  #watch(chat: number): void {
    if (this.#chats.has(chat)) return;
    const watcher = spawn('/usr/bin/caffeinate', ['-m', '-w', String(chat)], { stdio: 'ignore' });
    this.#chats.set(chat, watcher);
    watcher.unref();
    watcher.once('error', () => this.#chats.delete(chat));
    watcher.once('exit', (code) => {
      this.#chats.delete(chat);
      if (code !== 0) return;
      this.#onChatEnd?.(chat);
      this.#remove([...this.#previews.values()].filter(preview => preview.chat === chat));
    });
  }

  // The chat that would get this answer is gone.
  forget(answer: PreviewAnswer): void {
    this.#remove([...this.#previews.values()].filter(preview => preview.answer === answer));
  }

  delivers(id: string): boolean {
    return Boolean(this.#previews.get(id)?.answer);
  }

  async open(files: readonly string[], { pid, remote, terminal, answer }: PreviewOwner = {}): Promise<PreviewGallery> {
    if (!Array.isArray(files) || !files.length || files.length > MAX_FILES || files.some(path => typeof path !== 'string' || !isAbsolute(path))) {
      throw new Error(`Select between 1 and ${MAX_FILES} local files using absolute paths.`);
    }
    const roots = (await Promise.allSettled(this.#roots.map(root => realpath(root))))
      .flatMap(result => result.status === 'fulfilled' ? [result.value + sep] : []);
    const items = await Promise.all(files.map(path => this.#inspect(path, roots)));
    this.#prune();
    const chat = pid ?? remote;
    const expires = chat ? Infinity : Date.now() + MAX_ASSET_AGE_MS;
    const gallery = items.map(({ name, title, asset }) => {
      const id = randomUUID();
      this.#assets.set(id, { ...asset, expires });
      return { id, name, kind: asset.kind, ...(title ? { title } : {}) };
    });
    const earlier = chat && isPlan(gallery) ? this.#earlierPlan(chat, items[0].asset.path) : undefined;
    const result = {
      id: earlier?.gallery.id ?? randomUUID(), files: gallery, opened: Date.now(),
      ...(earlier ? { version: (earlier.gallery.version ?? 1) + 1 } : {}), ...(terminal ? { terminal } : {}),
    };
    if (earlier) {
      this.#assets.delete(earlier.gallery.files[0].id);
      this.#previews.delete(result.id);
    }
    this.#previews.set(result.id, { gallery: result, expires, chat, answer, waiting: earlier?.waiting ?? new Set() });
    if (pid) this.#watch(pid);
    if (this.#previews.size > MAX_PREVIEWS) this.#remove([this.#oldest()]);
    this.#scheduleExpiry();
    return result;
  }

  // The same file opened again by the same chat is a new version of its plan.
  #earlierPlan(chat: number | string, path: string): Preview | undefined {
    return [...this.#previews.values()].find((preview) => preview.chat === chat && isPlan(preview.gallery.files)
      && this.#assets.get(preview.gallery.files[0].id)?.path === path);
  }

  #oldest(): Preview {
    const previews = [...this.#previews.values()];
    return previews.find(({ gallery }) => gallery.answers) ?? previews[0];
  }

  async #inspect(path: string, roots: string[]): Promise<{ name: string; title?: string; asset: Omit<Asset, 'expires'> }> {
    const name = basename(path).replace(/\p{C}/gu, '').trim() || 'Preview';
    try {
      const canonical = await realpath(path);
      if (!roots.some(root => canonical.startsWith(root))) {
        throw new Error('Use a file in your code or temporary folder.');
      }
      const snapshot = await stat(canonical);
      if (!snapshot.isFile() || snapshot.size === 0 || snapshot.size > MAX_BYTES.video) {
        throw new Error('This file is empty, too large, or unavailable.');
      }
      const handle = await open(canonical, OPEN_ASSET);
      try {
        const opened = await handle.stat();
        if (!sameFile(snapshot, opened) || canonical !== await realpath(canonical)) {
          throw new Error('The file changed while opening. Try again.');
        }
        const header = Buffer.alloc(Math.min(opened.size, 8192));
        const { bytesRead } = await handle.read(header, 0, header.length, 0);
        const head = header.subarray(0, bytesRead);
        const media = identify(canonical, head);
        if (!media) throw new Error('This file type cannot be previewed.');
        if (opened.size > MAX_BYTES[media.kind]) throw new Error('This file is too large to preview.');
        const { dev, ino, size, ctimeMs } = opened;
        const title = media.kind === 'html' ? PAGE_TITLE.exec(head.toString('utf8'))?.[1].replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 120) : undefined;
        return { name, title, asset: { ...media, path: canonical, dev, ino, size, ctimeMs } };
      } finally {
        await handle.close();
      }
    } catch (error) {
      const message = (error as NodeJS.ErrnoException).code ? 'This file cannot be opened.' : (error as Error).message;
      throw new Error(`${name}: ${message}`);
    }
  }

  async serve(id: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const origin = request.headers.origin;
    if (origin && !UI_ORIGIN.test(origin)) { response.writeHead(403).end(); return; }
    if (origin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, Content-Encoding');
    }
    response.setHeader('Vary', 'Origin');
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Allow-Headers': 'Range' }).end();
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
    const asset = this.#assets.get(id);
    if (!asset || asset.expires <= Date.now()) { response.writeHead(404).end(); return; }
    const range = request.headers.range && asset.kind !== 'document' ? requestedRange(request.headers.range, asset.size) : undefined;
    if (request.headers.range && asset.kind !== 'document' && !range) {
      response.writeHead(416, { 'Content-Range': `bytes */${asset.size}` }).end();
      return;
    }
    try {
      const handle = await open(asset.path, OPEN_ASSET);
      try {
        const file = await handle.stat();
        if (!file.isFile() || !sameFile(file, asset)) {
          response.writeHead(404).end();
          return;
        }
        if (asset.kind === 'document') {
          await serveWordDocument(handle, asset, request.method, response);
          return;
        }
        const start = range?.start ?? 0;
        const end = range?.end ?? (asset.size - 1);
        const headers: Record<string, string | number> = {
          'Content-Type': asset.mime,
          'Content-Length': end - start + 1,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
        };
        if (asset.kind === 'html' || asset.mime === 'image/svg+xml') headers['Content-Disposition'] = 'attachment';
        if (range) headers['Content-Range'] = `bytes ${start}-${end}/${asset.size}`;
        response.writeHead(range ? 206 : 200, headers);
        if (request.method === 'HEAD') response.end();
        else await pipeline(handle.createReadStream({ start, end, autoClose: false }), response);
      } finally {
        await handle.close();
      }
    } catch {
      if (response.destroyed) return;
      if (response.headersSent) response.destroy();
      else response.writeHead(404).end();
    }
  }
}

async function serveWordDocument(handle: Awaited<ReturnType<typeof open>>, asset: Asset, method: string, response: ServerResponse): Promise<void> {
  const contents = Buffer.alloc(asset.size);
  const { bytesRead } = await handle.read(contents, 0, contents.length, 0);
  if (bytesRead !== contents.length || !sameFile(await handle.stat(), asset)) {
    response.writeHead(404).end();
    return;
  }
  const controller = new AbortController();
  function cancel(): void { controller.abort(); }
  response.once('close', cancel);
  try {
    const html = await renderWordPreview(contents, controller.signal);
    if (response.destroyed) return;
    response.writeHead(200, {
      'Content-Type': asset.mime,
      'Content-Length': html.length,
      'Content-Disposition': 'attachment',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    });
    response.end(method === 'HEAD' ? undefined : html);
  } finally {
    response.off('close', cancel);
  }
}

function socketUnavailable(path: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const peer = createConnection(path);
    peer.setTimeout(500);
    peer.once('connect', () => { peer.destroy(); resolve(false); });
    peer.once('timeout', () => { peer.destroy(); resolve(false); });
    peer.once('error', (error: NodeJS.ErrnoException) => {
      resolve(error.code === 'ECONNREFUSED' || error.code === 'ENOENT');
    });
  });
}

export async function prepareSocket(path: string): Promise<void> {
  const folder = lstatSync(dirname(path));
  const uid = process.getuid?.();
  if (!folder.isDirectory() || folder.uid !== uid || (folder.mode & 0o077)) {
    throw new Error('Joy preview requires a private control directory.');
  }
  const current = lstatSync(path, { throwIfNoEntry: false });
  if (!current) return;
  if (!current.isSocket() || current.uid !== uid || !await socketUnavailable(path)) {
    throw new Error('Joy preview control is already in use.');
  }
  const after = lstatSync(path, { throwIfNoEntry: false });
  if (!after) return;
  if (current.ino !== after.ino || current.dev !== after.dev) throw new Error('Joy preview control is already in use.');
  unlinkSync(path);
}

export async function startPreviewControl(path: string, registry: PreviewRegistry, publish: (preview: PreviewGallery) => void, identify?: (caller: unknown) => Promise<PreviewOwner>): Promise<{ close: () => Promise<void> }> {
  await prepareSocket(path);
  const connections = new Set<Socket>();
  const server = createServer(function connect(peer): void {
    connections.add(peer);
    peer.setTimeout(3000, () => peer.destroy());
    peer.once('error', () => peer.destroy());
    peer.once('close', () => connections.delete(peer));
    let request = Buffer.alloc(0);
    function reply(body: unknown): void { if (!peer.destroyed) peer.end(`${JSON.stringify(body)}\n`); }
    peer.on('data', function receive(chunk: Buffer): void {
      if (request.length + chunk.length > MAX_REQUEST_BYTES) {
        peer.removeListener('data', receive);
        reply({ ok: false, error: 'Preview request is too large.' });
        return;
      }
      request = Buffer.concat([request, chunk]);
      const end = request.indexOf(10);
      if (end < 0) return;
      peer.removeListener('data', receive);
      if (end !== request.length - 1) { reply({ ok: false, error: 'Send one preview request at a time.' }); return; }
      void (async (): Promise<void> => {
        try {
          const command: unknown = JSON.parse(request.subarray(0, end).toString('utf8'));
          const extras = command && typeof command === 'object' ? Object.keys(command).filter((key) => !('files' in command && key === 'caller')) : [];
          if (!command || typeof command !== 'object' || extras.length !== 1) {
            throw new Error('Expected a list of files or a preview to wait for.');
          }
          if ('selection' in command && typeof command.selection === 'string' && PREVIEW_ID.test(command.selection)) {
            reply({ ok: true, ...registry.selection(command.selection), ...(registry.delivers(command.selection) ? { delivers: true } : {}) });
            return;
          }
          if ('wait' in command && typeof command.wait === 'string' && PREVIEW_ID.test(command.wait)) {
            const delivers = registry.delivers(command.wait);
            peer.setTimeout(0);
            peer.once('close', registry.whenAnswered(command.wait, selection => reply({ ok: true, ...selection, ...(delivers ? { delivers } : {}) })));
            return;
          }
          if (!('files' in command) || !Array.isArray(command.files)) {
            throw new Error('Expected a list of files.');
          }
          const owner = 'caller' in command ? await identify?.(command.caller) : undefined;
          const preview = await registry.open(command.files, owner);
          if (peer.destroyed) return;
          publish(preview);
          reply({ ok: true, id: preview.id, ...(registry.delivers(preview.id) ? { delivers: true } : {}), ...(isPlan(preview.files) ? { plan: true } : {}) });
        } catch (error) {
          reply({ ok: false, error: error instanceof SyntaxError ? 'Invalid preview request.' : (error as Error).message });
        }
      })();
    });
  });
  server.maxConnections = MAX_CONNECTIONS;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(path, () => { server.removeListener('error', reject); resolve(); });
  });
  try { chmodSync(path, 0o600); }
  catch (error) { server.close(); throw error; }
  let closing: Promise<void> | undefined;
  return {
    close(): Promise<void> {
      closing ??= new Promise<void>((resolve) => {
        connections.forEach(peer => peer.destroy());
        server.close(() => resolve());
      });
      return closing;
    },
  };
}
