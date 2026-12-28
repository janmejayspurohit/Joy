import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { OutgoingFile } from '../web/src/terminals/fileDrop.ts';

const run = promisify(execFile);
// Each file gets a private folder of its own under /tmp, which macOS empties by itself.
const RECEIVE = 'umask 077; folder=$(mktemp -d /tmp/joy-files-XXXXXX) && cd "$folder" && tar -xf - && pwd';
const SEND = `set -o pipefail; COPYFILE_DISABLE=1 /usr/bin/tar --no-xattrs -cHf - -C "$1" "./$2" |
  "$3" -T -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 -o ClearAllForwardings=yes studio '${RECEIVE}'`;

export function isOutgoingFile(value: unknown): value is OutgoingFile {
  const { path, name, bytes } = (value ?? {}) as { path?: unknown; name?: unknown; bytes?: unknown };
  return (typeof path === 'string' && path.startsWith('/')) || (typeof name === 'string' && basename(name) === name && bytes instanceof Uint8Array);
}

// The ssh command in Joy's terminals keeps a file with the terminal's id for as long as it is connected to the Studio.
export async function isOnStudio(controlDir: string, terminal: string): Promise<boolean> {
  const keys = (await readdir(controlDir)).filter((name) => name.startsWith('ssh-'));
  const terminals = await Promise.all(keys.map((name) => readFile(join(controlDir, name), 'utf8').catch(() => undefined)));
  return terminals.includes(terminal);
}

async function sendPath(path: string, ssh: string): Promise<string> {
  const { stdout } = await run('/bin/bash', ['-c', SEND, 'joy-send', dirname(path), basename(path), ssh]);
  return join(stdout.trim(), basename(path));
}

async function sendBytes(name: string, bytes: Uint8Array, ssh: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'joy-paste-'));
  try {
    await writeFile(join(folder, name), bytes);
    return await sendPath(join(folder, name), ssh);
  } finally {
    await rm(folder, { recursive: true });
  }
}

// Returns where the copies are on the Studio.
export async function sendToStudio(files: readonly OutgoingFile[], ssh = '/usr/bin/ssh'): Promise<string[]> {
  const paths: string[] = [];
  for (const file of files) paths.push(await ('path' in file ? sendPath(file.path, ssh) : sendBytes(file.name, file.bytes, ssh)));
  return paths;
}
