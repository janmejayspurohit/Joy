import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const VS_CODE = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code';

function fullPath(cwd: string, path: string): string | undefined {
  if (path === '~' || path.startsWith('~/')) return join(homedir(), path.slice(1));
  if (isAbsolute(path)) return join(path);
  return isAbsolute(cwd) ? join(cwd, path) : undefined;
}

export async function findFiles(cwd: string, paths: string[]): Promise<(string | undefined)[]> {
  return Promise.all(paths.map(async function find(path): Promise<string | undefined> {
    const full = fullPath(cwd, path);
    if (!full) return undefined;
    return stat(full).then((info) => (info.isFile() || info.isDirectory() ? full : undefined), () => undefined);
  }));
}

export function editorTarget(path: string, line?: number, column?: number): string {
  return [path, line, line && column].filter(Boolean).join(':');
}

// Never opens with the default app, which would run a script or an app bundle named in terminal output.
export async function openFile(path: string, line: number | undefined, column: number | undefined, reveal: (path: string) => void): Promise<void> {
  const info = await stat(path).catch(() => undefined);
  if (!info) return;
  if (!info.isFile()) { reveal(path); return; }
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('JOY_')));
  execFile(VS_CODE, ['-g', editorTarget(path, line, column)], { env }, function opened(error): void { if (error) reveal(path); });
}
