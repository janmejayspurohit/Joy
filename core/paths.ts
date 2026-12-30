import { homedir, tmpdir } from 'node:os';
import { closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const HOME = homedir();
export const JOY_HOME = process.env.JOY_HOME ?? join(HOME, '.joy');
export const DB_PATH = join(JOY_HOME, 'joy.db');
export const PTYD_SOCK = join(JOY_HOME, 'ptyd.sock');
export const CONTROL_DIR = join(JOY_HOME, 'control');
// Drawings that arrive over SSH, for as long as their chat runs.
export const REMOTE_DIR = join(JOY_HOME, 'remote-previews');
export const LOG_DIR = join(JOY_HOME, 'logs');
// Only files under these folders can be opened in a visual preview.
export const PREVIEW_ROOTS = ['/tmp', join(HOME, 'code')];

const UID = process.getuid?.();

export function privateDirectory(path: string): void {
  if (!lstatSync(path, { throwIfNoEntry: false })) mkdirSync(path, { recursive: true, mode: 0o700 });
  const info = lstatSync(path);
  if (!info.isDirectory() || info.uid !== UID) throw new Error(`Expected a private Joy directory: ${path}`);
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const opened = fstatSync(fd);
    if (opened.uid !== UID) throw new Error(`Expected a private Joy directory: ${path}`);
    if ((opened.mode & 0o7777) !== 0o700) fchmodSync(fd, 0o700);
  } finally {
    closeSync(fd);
  }
}

export function privateFile(path: string, create = false): boolean {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info && !create) return false;
  if (info && (!info.isFile() || info.nlink !== 1 || info.uid !== UID)) throw new Error(`Expected a private Joy file: ${path}`);
  const flags = info ? constants.O_RDONLY : constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY;
  let fd: number;
  try {
    fd = openSync(path, flags | constants.O_NONBLOCK | constants.O_NOFOLLOW, 0o600);
  } catch (error) {
    if (!create && (error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.uid !== UID) throw new Error(`Expected a private Joy file: ${path}`);
    if ((opened.mode & 0o7777) !== 0o600) fchmodSync(fd, 0o600);
    return true;
  } finally {
    closeSync(fd);
  }
}

export function privateDbFiles(path: string, create = false): void {
  if (path === ':memory:') return;
  for (const suffix of ['-wal', '-shm', '-journal']) privateFile(`${path}${suffix}`);
  privateFile(path, create);
}

function restrictChildren(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() || entry.isSymbolicLink()) privateFile(join(dir, entry.name));
  }
}

function existingPath(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path);
  return join(existingPath(dirname(path)), relative(dirname(path), path));
}

function dedicatedRoot(path: string): void {
  const root = resolve(path);
  if (lstatSync(root, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Expected a private Joy directory: ${path}`);
  const actual = existingPath(root);
  for (const shared of [HOME, tmpdir()].map((dir) => existingPath(resolve(dir)))) {
    const subpath = relative(actual, shared);
    if (!subpath || (!isAbsolute(subpath) && subpath !== '..' && !subpath.startsWith(`..${sep}`))) {
      throw new Error(`Joy needs a dedicated data directory: ${path}`);
    }
  }
  privateDirectory(root);
}

export function ensureDirs(): void {
  dedicatedRoot(JOY_HOME);
  [CONTROL_DIR, LOG_DIR].forEach((dir) => { privateDirectory(dir); restrictChildren(dir); });
  privateDbFiles(DB_PATH);
}
