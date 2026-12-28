import { execFile } from 'node:child_process';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { UpdateState } from '../web/src/updates.ts';

const run = promisify(execFile);
const RELEASES = 'https://api.github.com/repos/janmejayspurohit/Joy/releases';
const IMAGE = 'Joy.dmg';
const CHECK_EVERY_MS = 12 * 60 * 60_000;

type Asset = { name: string; url: string; size: number };
type Release = { tag_name: string; assets: Asset[] };
type Options = {
  version: string;
  bundle: string;
  folder: string;
  readKey: () => Promise<string | undefined>;
  publish: (state: UpdateState) => void;
  restart: () => Promise<void>;
  requirement?: string;
  fetch?: typeof fetch;
};

class KeyNeeded extends Error {}

export function isNewer(next: string, current: string): boolean {
  const [a, b] = [next, current].map((version) => version.split('.').map(Number));
  const at = a.findIndex((part, index) => part !== b[index]);
  return at >= 0 && a[at] > b[at];
}

// What macOS uses to tell that two apps come from the same signer.
async function signerOf(bundle: string): Promise<string> {
  const { stdout } = await run('/usr/bin/codesign', ['-d', '-r-', bundle]);
  const requirement = /designated => (.+)/.exec(stdout)?.[1];
  if (!requirement) throw new Error('This copy of Joy is not signed, so it cannot update itself.');
  return requirement;
}

// Finds a newer release, downloads and checks it, and puts it in place of the running app.
export class Updates {
  readonly #options: Options;
  #state: UpdateState;
  #checkedAt = 0;
  #working: Promise<void> | undefined;

  constructor(options: Options) {
    this.#options = options;
    this.#state = { version: options.version, status: 'idle' };
  }

  get state(): UpdateState {
    return this.#state;
  }

  async checkIfDue(): Promise<void> {
    if (Date.now() - this.#checkedAt >= CHECK_EVERY_MS && this.#state.status !== 'ready') await this.#check();
  }

  async updateNow(): Promise<void> {
    if (this.#state.status !== 'ready') await this.#check();
    await this.install();
  }

  async install(): Promise<void> {
    if (await this.replace()) await this.#options.restart();
  }

  // The app that is running keeps working from the files it has open.
  async replace(): Promise<boolean> {
    if (this.#state.status !== 'ready') return false;
    const { bundle, folder } = this.#options;
    const previous = join(folder, 'previous.app');
    this.#set({ status: 'installing', next: this.#state.next });
    try {
      await rename(bundle, previous);
      await rename(join(folder, 'Joy.app'), bundle).catch(async (error: unknown) => {
        await rename(previous, bundle);
        throw error;
      });
      return true;
    } catch (error) {
      this.#fail(error);
      return false;
    }
  }

  #check(): Promise<void> {
    this.#checkedAt = Date.now();
    this.#working ??= this.#find().catch((error: unknown) => this.#fail(error)).finally(() => { this.#working = undefined; });
    return this.#working;
  }

  async #find(): Promise<void> {
    this.#set({ status: 'checking' });
    const { tag_name: tag, assets } = await (await this.#get(`${RELEASES}/latest`, 'application/vnd.github+json')).json() as Release;
    const next = tag.replace(/^v/, '');
    if (!isNewer(next, this.#options.version)) { this.#set({ status: 'latest' }); return; }
    const image = assets.find(({ name, url }) => name === IMAGE && url.startsWith(`${RELEASES}/assets/`));
    if (!image) throw new Error(`Joy ${next} has no ${IMAGE}.`);
    const { folder } = this.#options;
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { mode: 0o700 });
    await this.#download(image, next);
    await this.#unpack(next);
    this.#set({ status: 'ready', next });
  }

  async #get(url: string, accept: string): Promise<Response> {
    const key = await this.#options.readKey();
    const response = await (this.#options.fetch ?? fetch)(url, { headers: { Accept: accept, ...(key ? { Authorization: `Bearer ${key}` } : {}) } });
    if (response.ok) return response;
    if ([401, 403, 404].includes(response.status)) throw new KeyNeeded(key ? 'GitHub did not accept the key.' : undefined);
    throw new Error(`GitHub answered ${response.status}.`);
  }

  async #download({ url, size }: Asset, next: string): Promise<void> {
    const { body } = await this.#get(url, 'application/octet-stream');
    if (!body) throw new Error('The download was empty.');
    const file = await open(join(this.#options.folder, IMAGE), 'w', 0o600);
    let received = 0;
    try {
      for await (const chunk of body) {
        await file.writeFile(chunk);
        received += chunk.length;
        const percent = Math.floor(100 * received / size);
        if (percent !== this.#state.percent) this.#set({ status: 'downloading', next, percent });
      }
    } finally {
      await file.close();
    }
    if (received !== size) throw new Error('The download stopped early.');
  }

  async #unpack(next: string): Promise<void> {
    const { folder, bundle, requirement } = this.#options;
    const [disk, app] = [join(folder, 'disk'), join(folder, 'Joy.app')];
    await run('/usr/bin/hdiutil', ['attach', '-quiet', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', disk, join(folder, IMAGE)]);
    try { await run('/usr/bin/ditto', [join(disk, 'Joy.app'), app]); }
    finally { await run('/usr/bin/hdiutil', ['detach', '-quiet', '-force', disk]); }
    await rm(join(folder, IMAGE));
    const signer = requirement ?? await signerOf(bundle);
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '-R', `=${signer}`, app])
      .catch(() => { throw new Error('The update is not signed by the same person as this Joy, so it was not installed.'); });
    const { stdout } = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents', 'Info.plist')]);
    if (stdout.trim() !== next) throw new Error(`The update says it is ${stdout.trim()}, not ${next}.`);
  }

  #fail(error: unknown): void {
    const { message } = error as Error;
    if (!(error instanceof KeyNeeded)) console.warn('Joy could not update:', message);
    this.#set({ status: error instanceof KeyNeeded ? 'key' : 'failed', problem: message || undefined });
  }

  #set(state: Omit<UpdateState, 'version'>): void {
    this.#state = { version: this.#options.version, ...state };
    this.#options.publish(this.#state);
  }
}
