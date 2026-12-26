import { execFile } from 'node:child_process';

export function shellCwd(pid: number): Promise<string | undefined> {
  return new Promise(resolve => {
    execFile('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn0'], { timeout: 1000, maxBuffer: 8192 }, (error, output) => {
      if (error) { resolve(undefined); return; }
      const field = output.split('\0').find(value => value.startsWith('n/'));
      resolve(field?.slice(1));
    });
  });
}
