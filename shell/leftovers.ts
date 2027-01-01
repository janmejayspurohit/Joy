import { spawn } from 'node:child_process';

/** Starts the helper that ends what outlives Joy. It sees what belongs to Joy only while the terminals run, so wait for this before closing them. */
export function endLeftovers(helper: string, daemonPid: number | undefined): Promise<void> {
  return new Promise((ready) => {
    const pids = [process.pid, daemonPid].filter((pid) => pid !== undefined);
    const child = spawn(helper, pids.map(String), { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.once('data', () => ready());
    child.once('error', (error) => { console.warn('Joy could not look for leftover programs:', error.message); ready(); });
    child.once('close', () => ready());
    child.unref();
  });
}
