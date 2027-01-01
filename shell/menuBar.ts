import { join } from 'node:path';
import { nativeImage, screen, Tray, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent, type Rectangle } from 'electron';
import type { Numbers, Pressure, Sample } from '../web/src/stats/stats.ts';
import { Helper } from './helper.ts';
import { MacStats } from './macStats.ts';

// Lets macOS keep the numbers where the user dragged them.
const PLACE_ID = '7c6b3d0e-2f4b-4a53-9a52-6d1f0f6b8e21';
const PANEL = { width: 372, height: 272 };
const PANEL_WITH_CLIPBOARD = { width: 372, height: 288 };
const CARD = { width: 356, height: 128 };
const MARGIN = 14;
const MAX_CARD_HEIGHT = 400;
const MAX_PICTURE_BYTES = 256 * 1024;
// The click that closes the tiles by leaving them must not open them again.
const SAME_CLICK_MS = 300;

/** `clipboard` is how many copies to keep, and 0 is none. */
export type StatsChoice = { numbers: boolean; graphs: boolean; alert: boolean; clipboard: number };
const NOTHING: StatsChoice = { numbers: false, graphs: false, alert: false, clipboard: 0 };
export type SmallPage = 'stats' | 'stats-and-clipboard' | 'pressure';
type Options = {
  /** Where `joy-stats` and `joy-clipboard` are. */
  programs: string;
  /** Opens one of Joy's small windows, still hidden. */
  open: (page: SmallPage, bounds: Rectangle) => BrowserWindow;
  /** For Joy's page, which paints them in its own font and draws the graphs above the terminal. */
  average: (numbers: Numbers) => void;
};

/** The Mac's numbers in the menu bar, the tiles and the clipboard under them, and the card that warns about heavy pressure. */
export class MenuBar {
  #options: Options;
  #stats: MacStats;
  #clipboard: Helper;
  #choice: StatsChoice = NOTHING;
  #tray: Tray | undefined;
  #panel: BrowserWindow | undefined;
  #card: BrowserWindow | undefined;
  #reason = '';
  #closedAt = 0;

  constructor(options: Options) {
    this.#options = options;
    this.#stats = new MacStats(join(options.programs, 'joy-stats'), {
      sample: (sample, pressure) => this.#send([sample], pressure),
      average: options.average,
      alert: (reason) => { if (this.#choice.alert) this.#warn(reason); },
    });
    this.#clipboard = new Helper(join(options.programs, 'joy-clipboard'), (line) => this.#panel?.webContents.send('clips', JSON.parse(line)));
  }

  choose(choice: StatsChoice): void {
    this.#choice = choice;
    if (!choice.numbers) {
      this.#panel?.close();
      this.#tray?.destroy();
      this.#tray = undefined;
    }
    if (!choice.alert) this.#card?.close();
    this.#stats.run(choice.numbers || choice.graphs || choice.alert);
    // Nothing leads to the clipboard without the numbers.
    this.#clipboard.run(choice.numbers && choice.clipboard > 0, `keep ${choice.clipboard}`);
  }

  stop(): void {
    this.choose(NOTHING);
  }

  show(picture: Uint8Array): void {
    if (!this.#choice.numbers || picture.byteLength > MAX_PICTURE_BYTES) return;
    const image = nativeImage.createFromBuffer(Buffer.from(picture), { scaleFactor: 2 });
    if (image.isEmpty()) return;
    if (this.#tray) { this.#tray.setImage(image); return; }
    this.#tray = new Tray(image, PLACE_ID);
    this.#tray.setToolTip('CPU, RAM, GPU and network. Click for the graphs.');
    this.#tray.on('click', () => this.toggle());
  }

  toggle(): void {
    if (this.#panel) { this.#panel.close(); return; }
    if (Date.now() - this.#closedAt < SAME_CLICK_MS) return;
    const item = this.#tray?.getBounds();
    const [page, size] = this.#choice.clipboard ? ['stats-and-clipboard', PANEL_WITH_CLIPBOARD] as const : ['stats', PANEL] as const;
    const { workArea } = item ? screen.getDisplayMatching(item) : screen.getPrimaryDisplay();
    const right = workArea.x + workArea.width - size.width - MARGIN;
    const panel = this.#options.open(page, {
      ...size,
      x: Math.round(item ? Math.max(workArea.x + MARGIN, Math.min(right, item.x + item.width / 2 - size.width / 2)) : right),
      y: workArea.y + 8,
    });
    this.#panel = panel;
    panel.on('blur', () => panel.close());
    panel.once('closed', () => {
      this.#panel = undefined;
      this.#closedAt = Date.now();
      this.#stats.watch(false);
    });
    this.#stats.watch(true);
  }

  /** What the card says, for the card alone. */
  reasonFor(event: IpcMainInvokeEvent): string | undefined {
    return event.sender === this.#card?.webContents ? this.#reason : undefined;
  }

  /** A small window has drawn itself. */
  ready(event: IpcMainEvent, height: unknown): void {
    if (event.sender === this.#panel?.webContents) {
      this.#send(this.#stats.history, this.#stats.pressure);
      this.#clipboard.tell('list');
      this.#panel.show();
    } else if (event.sender === this.#card?.webContents && typeof height === 'number' && height > 0 && height <= MAX_CARD_HEIGHT) {
      this.#card.setContentSize(CARD.width, Math.ceil(height));
      this.#card.showInactive();
    }
  }

  copyClip(event: IpcMainEvent, id: unknown): void {
    if (event.sender === this.#panel?.webContents && Number.isSafeInteger(id)) this.#clipboard.tell(`copy ${id as number}`);
  }

  clearClips(event: IpcMainEvent): void {
    if (event.sender === this.#panel?.webContents) this.#clipboard.tell('clear');
  }

  showGraphs(event: IpcMainEvent): void {
    if (event.sender !== this.#card?.webContents) return;
    this.#card.close();
    if (!this.#panel) this.toggle();
  }

  #send(samples: Sample[], pressure: Pressure): void {
    this.#panel?.webContents.send('stats-sample', { samples, pressure });
  }

  #warn(reason: string): void {
    this.#reason = reason;
    if (this.#card) return;
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    this.#card = this.#options.open('pressure', { ...CARD, x: workArea.x + workArea.width - CARD.width - MARGIN, y: workArea.y + MARGIN });
    this.#card.once('closed', () => { this.#card = undefined; });
  }
}
