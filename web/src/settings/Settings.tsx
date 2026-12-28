import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { APP_ICONS } from '../appIcons.ts';
import { core, type Settings as S } from '../client.ts';
import { PaletteIcon, ShieldIcon, TerminalIcon, UpdateIcon } from '../icons.tsx';
import { CloseButton } from '../preview/CloseButton.tsx';
import type { Resolved } from '../themes.ts';
import { downloaded, type UpdateState } from '../updates.ts';
import { Appearance } from './Appearance.tsx';
import { Permissions } from './Permissions.tsx';
import { Terminals } from './Terminals.tsx';
import { Updates } from './Updates.tsx';
import './settings.css';

export type SettingsTab = 'look' | 'terminal' | 'permissions' | 'updates';
const TABS: { id: SettingsTab; label: string; Icon: () => ReactElement }[] = [
  { id: 'look', label: 'Appearance', Icon: PaletteIcon }, { id: 'terminal', label: 'Terminals', Icon: TerminalIcon },
  { id: 'permissions', label: 'Permissions', Icon: ShieldIcon }, { id: 'updates', label: 'Updates', Icon: UpdateIcon },
];

type Props = { settings: S; theme: Resolved; update?: UpdateState; initialTab?: SettingsTab; showNews: () => void; onClose: () => void };

export function Settings({ settings, theme, update, initialTab = 'look', showNews, onClose }: Props): ReactElement {
  const [tab, setTab] = useState(initialTab);
  const dialog = useRef<HTMLDialogElement>(null);
  const set = (patch: Partial<S>): void => core.send({ t: 'settings.update', patch });
  const percent = downloaded(update);
  useLayoutEffect(function open() {
    const panel = dialog.current;
    if (!panel || panel.open) return;
    panel.showModal();
    panel.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, []);
  function dismiss(): void {
    dialog.current?.close();
    onClose();
  }
  return (
    <dialog className="settings" data-icon={settings.icon} ref={dialog} aria-labelledby="settings-title" onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <aside>
        <h1 id="settings-title">Settings</h1>
        <nav role="tablist" aria-orientation="vertical">{TABS.map(({ id, label, Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
          <Icon />{label}{id === 'updates' && percent !== undefined && <em>{percent}%</em>}{id === 'updates' && update?.status === 'ready' && <span className="update-badge">1</span>}
        </button>)}</nav>
        <p><img src={APP_ICONS[settings.icon].image} alt="" width="28" height="28" />Joy {update?.version}</p>
      </aside>
      <div className="settings-page">
        <header><h2>{TABS.find(({ id }) => id === tab)?.label}</h2><CloseButton onClick={dismiss} /></header>
        <div key={tab} className="settings-scroll" role="tabpanel">
          {tab === 'look' && <Appearance settings={settings} dark={theme.dark} set={set} />}
          {tab === 'terminal' && <Terminals settings={settings} theme={theme} set={set} openPermissions={() => setTab('permissions')} />}
          {tab === 'permissions' && <Permissions settings={settings} set={set} />}
          {tab === 'updates' && <Updates settings={settings} state={update} set={set} showNews={showNews} />}
        </div>
      </div>
    </dialog>
  );
}
