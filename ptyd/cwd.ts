import { execFile } from 'node:child_process';

export function shellCwd(pid: number): Promise<string | undefined> {
  return new Promise(resolve => {
    execFile('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fcn0'], { timeout: 1000, maxBuffer: 8192 }, (error, output) => {
      // Until it becomes the shell, node-pty's helper can still be in the folder Joy runs in.
      if (error || output.includes('cspawn-helper\0')) { resolve(undefined); return; }
      const field = output.split('\0').find(value => value.startsWith('n/'));
      resolve(field?.slice(1));
    });
  });
}
