import { createHash } from 'node:crypto';
import { createReadStream, rmSync } from 'node:fs';
import { chmod, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { createServer, type Socket } from 'node:net';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { privateDirectory } from './paths.ts';
import { prepareSocket, type PreviewAnswer, type PreviewGallery, type PreviewRegistry } from './preview.ts';
import { isPlan } from './previewLimits.ts';
import { Wire } from './wire.ts';

export const SSH_KEY = /^[0-9a-f]{32}$/;
const MAX_FILES = 12;
const MAX_TOTAL_BYTES = 256 * 1024 ** 2;

type RemoteFile = { path: string; size: number };

function isRemoteFile(value: unknown): value is RemoteFile {
  const { path, size } = (value ?? {}) as Partial<RemoteFile>;
  return typeof path === 'string' && typeof size === 'number' && Number.isSafeInteger(size) && size > 0;
}

export async function sendFiles(socket: Socket, files: readonly RemoteFile[]): Promise<void> {
  for (const { path, size } of files) await pipeline(createReadStream(path, { end: size - 1 }), socket, { end: false });
}

export function withSizes(paths: readonly string[]): Promise<RemoteFile[]> {
  return Promise.all(paths.map(async path => ({ path, size: (await stat(path)).size })));
}

// The ssh command in Joy's terminals carries this socket to the Mac it connects to. A preview from there is a set of
// files, never a path on this Mac, and its answer goes only to the terminal that opened the connection.
export async function startRemotePreviews(controlDir: string, filesDir: string, registry: PreviewRegistry,
  publish: (preview: PreviewGallery) => void, type: (terminal: string, text: string) => void): Promise<{ close: () => void }> {
  await rm(filesDir, { recursive: true, force: true });
  privateDirectory(filesDir);
  const path = join(controlDir, 'remote.sock');
  await prepareSocket(path);
  const peers = new Set<Socket>();
  // How many connections show the files in a folder. The last one takes them along.
  const users = new Map<string, number>();

  function release(folder: string): void {
    const left = (users.get(folder) ?? 0) - 1;
    if (left > 0) { users.set(folder, left); return; }
    users.delete(folder);
    rmSync(folder, { recursive: true, force: true });
  }

  async function show(peer: Socket, wire: Wire, folders: string[]): Promise<PreviewAnswer> {
    const { key, chat, files } = await wire.line() ?? {};
    if (typeof key !== 'string' || !SSH_KEY.test(key)) throw new Error('Expected a preview from a Joy terminal.');
    const terminal = await readFile(join(controlDir, `ssh-${key}`), 'utf8').catch(() => undefined);
    if (!terminal) throw new Error('That Joy terminal is closed.');
    if (!Array.isArray(files) || !files.length || files.length > MAX_FILES || !files.every(isRemoteFile)
      || files.reduce((total, { size }) => total + size, 0) > MAX_TOTAL_BYTES) throw new Error('These files are too large, too many, or missing.');

    const paths: string[] = [];
    for (const file of files) {
      // The same file of the same chat keeps its place, so a changed plan becomes its next version.
      const folder = join(filesDir, createHash('sha256').update(`${key}\n${file.path}`).digest('hex'));
      users.set(folder, (users.get(folder) ?? 0) + 1);
      folders.push(folder);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      paths.push(join(folder, basename(file.path)));
      await wire.save(paths[paths.length - 1], file.size);
    }

    const arrivals: (() => void)[] = [];
    async function answer({ images = [], ...result }: Parameters<PreviewAnswer>[0], gallery: PreviewGallery): Promise<{ arrived: Promise<void> }> {
      const pictures = await withSizes(images);
      const arrived = new Promise<void>((resolve) => { arrivals.push(resolve); });
      wire.send({ result, gallery, images: pictures });
      await sendFiles(peer, pictures);
      return { arrived };
    }
    const preview = await registry.open(paths, { remote: `${key}:${String(chat)}`, terminal, answer });
    publish(preview);
    wire.send({ id: preview.id, plan: isPlan(preview.files) });
    void listen(wire, function heard({ text, arrived }): void {
      // Only an answer the user has just sent is typed.
      if (typeof text === 'string' && arrivals.length) type(terminal, text);
      if (arrived) arrivals.shift()?.();
    });
    return answer;
  }

  const server = createServer(function connect(peer): void {
    peers.add(peer);
    const folders: string[] = [];
    const wire = new Wire(peer);
    const shown = show(peer, wire, folders).catch(function refused(error: Error): undefined {
      wire.send({ error: error.message });
      peer.end();
    });
    peer.on('error', () => peer.destroy());
    peer.once('close', async function ended(): Promise<void> {
      peers.delete(peer);
      const answer = await shown;
      if (answer) registry.forget(answer);
      folders.forEach(release);
    });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(path, resolve); });
  await chmod(path, 0o600);
  return { close: () => { peers.forEach(peer => peer.destroy()); server.close(); } };
}

async function listen(wire: Wire, heard: (line: Record<string, unknown>) => void): Promise<void> {
  for (let line = await wire.line(); line; line = await wire.line()) heard(line);
}
