import { DatabaseSync } from 'node:sqlite';
import { privateDbFiles } from './paths.ts';

export type AppIcon = 'sharingan' | 'rasengan';

export type TerminalColors = { background: string; foreground: string; cursor: string; selection: string; ansi: string[] };

export type City = { name: string; latitude: number; longitude: number };

export type Microphone = { id: string; name: string };

export type Settings = {
  mode: 'system' | 'dark' | 'light';
  theme: string;
  accent: string;
  terminalFont: string;
  terminalFontSize: number;
  terminalFontWeight: number;
  terminalColors: string;
  customTerminalColors?: TerminalColors;
  icon: AppIcon;
  /** The sky outside fills the sidebar, and moves with the weather logo. */
  sky: boolean;
  /** The sidebar waits behind the right edge of the window until the pointer gets there. */
  hideSidebar: boolean;
  /** The Mac's numbers in the menu bar, with the tiles under them. */
  menuBarStats: boolean;
  /** The last things that were copied, on a second screen beside the tiles. */
  clipboardHistory: boolean;
  clipboardSize: number;
  /** The bar with graphs above the terminal. */
  terminalGraphs: boolean;
  /** A card when the Mac is under heavy pressure. */
  pressureAlert: boolean;
  city: City | null;
  microphone: Microphone | null;
  recordingsFolder: string | null;
  hideWhatsNew: boolean;
  /** The version whose news this Mac has seen. */
  seenVersion: string | null;
};

const DEFAULTS: Settings = { mode: 'system', theme: 'graphite', accent: 'electric', terminalFont: 'ptmono', terminalFontSize: 13, terminalFontWeight: 400, terminalColors: 'joy', icon: 'sharingan', sky: true, hideSidebar: false, menuBarStats: true, clipboardHistory: false, clipboardSize: 50, terminalGraphs: false, pressureAlert: true, city: null, microphone: null, recordingsFolder: null, hideWhatsNew: false, seenVersion: null };

export class SettingsStore {
  #db: DatabaseSync;
  #value: Settings;

  constructor(path: string) {
    privateDbFiles(path, true);
    this.#db = new DatabaseSync(path);
    this.#db.exec('PRAGMA journal_mode=WAL');
    this.#db.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    privateDbFiles(path);
    const saved = this.#db.prepare("SELECT v FROM kv WHERE k = 'settings'").get();
    this.#value = { ...DEFAULTS, ...(JSON.parse(String(saved?.v ?? '{}')) as Partial<Settings>) };
  }

  get(): Settings {
    return this.#value;
  }

  update(patch: Partial<Settings>): Settings {
    const next = { ...this.#value, ...patch };
    this.#db.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('settings', ?)").run(JSON.stringify(next));
    this.#value = next;
    return next;
  }

  close(): void {
    this.#db.close();
  }
}
