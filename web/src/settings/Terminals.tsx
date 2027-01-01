import { useEffect, useState, type ReactElement } from 'react';
import { core, type Settings } from '../client.ts';
import { TERMINAL_FONTS, TERMINAL_SIZES, WEIGHT_NAMES, terminalTypeface } from '../fonts.ts';
import type { Resolved } from '../themes.ts';
import { DEFAULT_RECORDINGS_FOLDER } from '../voice/recordings.ts';
import { Card, Row, Status } from './rows.tsx';
import { TerminalColorsSettings } from './TerminalColorsSettings.tsx';

type Props = { settings: Settings; set: (patch: Partial<Settings>) => void };

function Font({ settings, set }: Props): ReactElement {
  const { family, size, weight, weights } = terminalTypeface(settings.terminalFont, settings.terminalFontSize, settings.terminalFontWeight);
  return <Card title="Font">
    <Row title="Font"><span className="setting-controls">
      <select aria-label="Font" value={settings.terminalFont} onChange={(e) => set({ terminalFont: e.target.value })}>{Object.entries(TERMINAL_FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}</select>
      <select aria-label="Weight" value={weight} onChange={(e) => set({ terminalFontWeight: Number(e.target.value) })}>{weights.map((n) => <option key={n} value={n}>{WEIGHT_NAMES[n]}</option>)}</select>
      <select aria-label="Size" value={settings.terminalFontSize} onChange={(e) => set({ terminalFontSize: Number(e.target.value) })}>{TERMINAL_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select>
    </span></Row>
    <p className="setting-sample" style={{ fontFamily: family, fontSize: size, fontWeight: weight }}>~/code $ git status 0O 1lI {'=> != []'}</p>
  </Card>;
}

function Dictation({ settings: { recordingsFolder: chosen }, set }: Props): ReactElement {
  const [talkKey, setTalkKey] = useState<boolean>();
  useEffect(function askForTalkKey() { void window.joyEar?.talkKey?.().then(setTalkKey); }, []);
  const { home } = core.snap;
  const folder = chosen?.startsWith(`${home}/`) ? `~${chosen.slice(home.length)}` : chosen ?? `~/${DEFAULT_RECORDINGS_FOLDER}`;
  function pick(): void {
    void window.joyEar?.chooseRecordingsFolder?.().then((path) => { if (path) set({ recordingsFolder: path }); });
  }
  return <Card title="Dictation">
    <Row title="Talk in a terminal" note={<><kbd>Space</kbd> twice to start, <kbd>Space</kbd> or <kbd>Return</kbd> to send, <kbd>Esc</kbd> to insert it without sending</>} />
    <Row title="Talk from any app" note="Press it to start and again to stop. While Joy is off screen, what you say is saved as a recording.">
      <span className="setting-controls">{talkKey === false && <Status good={false}>Another app uses it</Status>}<kbd>⌃⌥Space</kbd></span>
    </Row>
    <Row title="Recordings" note={`Saved to ${folder}`}><span className="setting-controls">
      {chosen !== null && <button type="button" onClick={() => set({ recordingsFolder: null })}>Use Desktop</button>}
      <button type="button" onClick={() => window.joyEar?.showRecordings?.()}>Show in Finder</button>
      <button type="button" onClick={pick}>Change…</button>
    </span></Row>
  </Card>;
}

export function Terminals({ settings, theme, set }: Props & { theme: Resolved }): ReactElement {
  return <>
    <Font settings={settings} set={set} />
    <TerminalColorsSettings settings={settings} theme={theme} set={set} />
    <Dictation settings={settings} set={set} />
    <Card title="Shortcuts">
      <Row title="Split right"><span><kbd>⌘E</kbd> or <kbd>⌘D</kbd></span></Row>
      <Row title="Split below"><span><kbd>⌘⇧E</kbd> or <kbd>⌘⇧D</kbd></span></Row>
    </Card>
  </>;
}
