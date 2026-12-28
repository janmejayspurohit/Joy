import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { core, type Settings as S } from '../client.ts';
import { THEMES, ACCENTS, type Resolved } from '../themes.ts';
import { APP_ICONS } from '../appIcons.ts';
import { TERMINAL_FONTS, TERMINAL_SIZES, WEIGHT_NAMES, terminalTypeface } from '../fonts.ts';
import { Permissions } from './Permissions.tsx';
import { TerminalColorsSettings } from './TerminalColorsSettings.tsx';
import { Updates } from './Updates.tsx';
import { DEFAULT_RECORDINGS_FOLDER } from '../voice/recordings.ts';
import type { SpaceShortcutState } from '../voice/spaceKeys.ts';

export type SettingsTab = 'look' | 'terminal' | 'permissions' | 'updates';
const TABS: { id: SettingsTab; label: string }[] = [{ id: 'look', label: 'Appearance' }, { id: 'terminal', label: 'Terminals' }, { id: 'permissions', label: 'Permissions' }, { id: 'updates', label: 'Updates' }];
const MODES: Record<S['mode'], string> = { system: 'Match macOS', dark: 'Dark', light: 'Light' };
const BACKGROUND_SHORTCUT: Record<SpaceShortcutState, string> = {
  starting: 'Background shortcut is starting',
  ready: 'Background shortcut is on',
  permission: 'Background shortcut needs macOS Input Monitoring',
  unavailable: 'Background shortcut unavailable',
};

export function Settings({ settings, theme, initialTab = 'look', showNews, onClose }: { settings: S; theme: Resolved; initialTab?: SettingsTab; showNews: () => void; onClose: () => void }): ReactElement {
  const [tab, setTab] = useState(initialTab);
  const dialog = useRef<HTMLDialogElement>(null);
  const set = (patch: Partial<S>): void => core.send({ t: 'settings.update', patch });
  useLayoutEffect(function open() {
    const panel = dialog.current;
    if (!panel || panel.open) return;
    panel.showModal();
    panel.querySelector('button')?.focus({ preventScroll: true });
  }, []);
  function dismiss(): void {
    dialog.current?.close();
    onClose();
  }
  return (
    <dialog className="modal" ref={dialog} aria-labelledby="settings-title" onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <header><h2 id="settings-title">Settings</h2><button type="button" onClick={dismiss}>Done</button></header>
      <div className="modal-body">
        <nav className="tabs" role="tablist">{TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}</nav>
        <div className="tab-panel" role="tabpanel">
          {tab === 'look' && <Look settings={settings} set={set} />}
          {tab === 'terminal' && <Terminal settings={settings} theme={theme} set={set} openPermissions={() => setTab('permissions')} />}
          {tab === 'permissions' && <Permissions settings={settings} set={set} />}
          {tab === 'updates' && <Updates settings={settings} set={set} showNews={showNews} />}
        </div>
      </div>
    </dialog>
  );
}

function Look({ settings, set }: { settings: S; set: (p: Partial<S>) => void }): ReactElement {
  return (
    <div className="look">
      <fieldset className="seg"><legend>Mode</legend>
        {(['system', 'dark', 'light'] as const).map((m) => <label key={m}><input type="radio" name="mode" checked={settings.mode === m} onChange={() => set({ mode: m })} />{MODES[m]}</label>)}
      </fieldset>
      <fieldset className="theme-grid"><legend>Theme</legend>
        {Object.entries(THEMES).map(([k, t]) => (
          <label key={k} className={settings.theme === k ? 'theme-card active' : 'theme-card'}>
            <input type="radio" name="theme" checked={settings.theme === k} onChange={() => set({ theme: k })} />
            <span className="theme-swatch" aria-hidden="true"><span style={{ background: t.dark.surface }} /><span style={{ background: t.light.surface }} /></span>{t.label}
          </label>
        ))}
      </fieldset>
      <fieldset className="accent-grid"><legend>Accent</legend>
        {Object.entries(ACCENTS).map(([k, a]) => (
          <label key={k} className={settings.accent === k ? 'accent active' : 'accent'}>
            <input type="radio" name="accent" checked={settings.accent === k} onChange={() => set({ accent: k })} />
            <span className="accent-dot" aria-hidden="true" style={{ background: a.dark, color: a.dark }} />{a.label}
          </label>
        ))}
      </fieldset>
      <fieldset className="seg"><legend>Open Joy in</legend>
        {[true, false].map((full) => <label key={String(full)}><input type="radio" name="open" checked={settings.openFullScreen === full} onChange={() => set({ openFullScreen: full })} />{full ? 'Full screen' : 'A window'}</label>)}
      </fieldset>
      <fieldset className="icon-grid"><legend>App icon</legend>
        {(Object.keys(APP_ICONS) as S['icon'][]).map((k) => (
          <label key={k} className={settings.icon === k ? 'icon-card active' : 'icon-card'}>
            <input type="radio" name="icon" checked={settings.icon === k} onChange={() => set({ icon: k })} />
            <img src={APP_ICONS[k].image} alt="" width="64" height="64" />{APP_ICONS[k].label}
          </label>
        ))}
      </fieldset>
      <p className="muted">Weather by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, CC BY 4.0.</p>
    </div>
  );
}

function useBackgroundShortcut(): SpaceShortcutState {
  const [state, setState] = useState<SpaceShortcutState>('starting');
  useEffect(function watchSpaceState() {
    const ear = window.joyEar;
    let pending = true;
    const unsubscribe = ear?.onSpaceState?.(function update(next) {
      pending = false;
      setState(next);
    });
    void ear?.spaceState?.().then((next) => { if (pending) setState(next); }, () => { if (pending) setState('unavailable'); });
    return function cleanup(): void { pending = false; unsubscribe?.(); };
  }, []);
  return state;
}

function RecordingsFolder({ chosen, choose }: { chosen: string | null; choose: (path: string | null) => void }): ReactElement {
  const { home } = core.snap;
  const folder = chosen?.startsWith(`${home}/`) ? `~${chosen.slice(home.length)}` : chosen ?? `~/${DEFAULT_RECORDINGS_FOLDER}`;
  function pick(): void {
    void window.joyEar?.chooseRecordingsFolder?.().then((path) => { if (path) choose(path); });
  }
  return (
    <fieldset className="recordings-folder"><legend>Recordings</legend>
      <p className="muted">While Joy is off screen, pressing <kbd>Space</kbd> twice records what you say to a text file. Press it twice again to stop.</p>
      <p className="recordings-choice"><span>Save to <strong>{folder}</strong></span>
        <button type="button" onClick={pick}>Change…</button>
        {chosen !== null && <button type="button" onClick={() => choose(null)}>Use Desktop</button>}
        <button type="button" onClick={() => window.joyEar?.showRecordings?.()}>Show in Finder</button></p>
    </fieldset>
  );
}

function Terminal({ settings, theme, set, openPermissions }: { settings: S; theme: Resolved; set: (p: Partial<S>) => void; openPermissions: () => void }): ReactElement {
  const shortcut = useBackgroundShortcut();
  const { family, size, weight, weights } = terminalTypeface(settings.terminalFont, settings.terminalFontSize, settings.terminalFontWeight);
  return <>
    <fieldset className="font-pick"><legend>Terminal font</legend>
      <label>Font<select value={settings.terminalFont} onChange={(e) => set({ terminalFont: e.target.value })}>{Object.entries(TERMINAL_FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}</select></label>
      <label>Weight<select value={weight} onChange={(e) => set({ terminalFontWeight: Number(e.target.value) })}>{weights.map((n) => <option key={n} value={n}>{WEIGHT_NAMES[n]}</option>)}</select></label>
      <label>Size<select value={settings.terminalFontSize} onChange={(e) => set({ terminalFontSize: Number(e.target.value) })}>{TERMINAL_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      <p className="font-sample" style={{ fontFamily: family, fontSize: size, fontWeight: weight }}>~/code $ git status 0O 1lI {'=> != []'}</p>
    </fieldset>
    <TerminalColorsSettings settings={settings} theme={theme} set={set} />
    <fieldset><legend>Dictation</legend>
      <p className="muted">Press <kbd>Space</kbd> twice in a terminal to talk. <kbd>Space</kbd> or <kbd>Return</kbd> sends it. <kbd>Esc</kbd> inserts it without sending.</p>
      <p className="muted" role="status">{BACKGROUND_SHORTCUT[shortcut]}{shortcut === 'permission' && <button type="button" className="tiny" onClick={openPermissions}>Fix…</button>}</p>
    </fieldset>
    <RecordingsFolder chosen={settings.recordingsFolder} choose={(recordingsFolder) => set({ recordingsFolder })} />
    <p className="muted"><kbd>⌘E</kbd> splits right. <kbd>⌘⇧E</kbd> splits below. The iTerm shortcuts <kbd>⌘D</kbd> and <kbd>⌘⇧D</kbd> also work.</p>
  </>;
}
