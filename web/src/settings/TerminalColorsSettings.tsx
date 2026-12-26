import { useEffect, useRef, type ReactElement } from 'react';
import type { Settings, TerminalColors } from '../client.ts';
import { ANSI_LABELS, TERMINAL_SCHEMES, terminalColors } from '../terminalColors.ts';
import type { Resolved } from '../themes.ts';

const PICK_DELAY_MS = 120;
const BASE = { background: 'Background', foreground: 'Text', cursor: 'Cursor', selection: 'Selection' };
type Base = keyof typeof BASE;

function ColorField({ label, value, pick }: { label: string; value: string; pick: (color: string) => void }): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<number>(undefined);
  useEffect(function follow() { if (input.current) input.current.value = value; }, [value]);
  // The picker reports every step of a drag, and each pick is saved.
  function change(color: string): void {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => pick(color), PICK_DELAY_MS);
  }
  return <label className="color-field"><input ref={input} type="color" defaultValue={value} onChange={(event) => change(event.currentTarget.value)} />{label}</label>;
}

function Swatch({ colors }: { colors: TerminalColors }): ReactElement {
  return <span className="scheme-swatch" aria-hidden="true" style={{ background: colors.background, color: colors.foreground }}>Aa{colors.ansi.slice(1, 7).map((color, index) => <i key={index} style={{ background: color }} />)}</span>;
}

function Sample({ colors: { background, foreground, selection, cursor, ansi } }: { colors: TerminalColors }): ReactElement {
  const ink = (index: number, text: string): ReactElement => <span style={{ color: ansi[index] }}>{text}</span>;
  return (
    <pre className="scheme-sample" aria-label="Preview" style={{ background, color: foreground }}>
      {ink(5, '●')} Update(src/app.ts){'\n'}  {ink(8, '└ Added 1 line, removed 1 line')}{'\n'}  {ink(1, "- const mode = 'slow';")}{'\n'}  {ink(2, "+ const mode = 'fast';")}{'\n'}
      {ink(3, '⚠ 1 warning')}  {ink(4, 'https://example.com')}  {ink(6, '~/code')}  <span style={{ background: selection }}>selected</span> <span style={{ background: cursor }}> </span>
    </pre>
  );
}

export function TerminalColorsSettings({ settings, theme, set }: { settings: Settings; theme: Resolved; set: (patch: Partial<Settings>) => void }): ReactElement {
  const current = settings.terminalColors;
  const colors = terminalColors(theme, current, settings.customTerminalColors);
  const schemes = [
    { name: 'joy', label: 'Match Joy', colors: terminalColors(theme) },
    ...Object.entries(TERMINAL_SCHEMES).map(([name, scheme]) => ({ name, ...scheme })),
    ...(settings.customTerminalColors ? [{ name: 'custom', label: 'Custom', colors: settings.customTerminalColors }] : []),
  ];
  const edit = (patch: Partial<TerminalColors>): void => set({ terminalColors: 'custom', customTerminalColors: { ...colors, ...patch } });
  return (
    <fieldset className="terminal-colors"><legend>Terminal colors</legend>
      <div className="scheme-grid">
        {schemes.map(({ name, label, colors: preview }) => (
          <label key={name} className={current === name ? 'theme-card active' : 'theme-card'}>
            <input type="radio" name="terminal-colors" checked={current === name} onChange={() => set({ terminalColors: name })} />
            <Swatch colors={preview} />{label}
          </label>
        ))}
      </div>
      <Sample colors={colors} />
      <p className="muted">Change any color to make it your own. It is saved as Custom.</p>
      <div className="color-grid">
        {(Object.keys(BASE) as Base[]).map((key) => <ColorField key={key} label={BASE[key]} value={colors[key]} pick={(color) => edit({ [key]: color })} />)}
      </div>
      <div className="color-grid">
        {ANSI_LABELS.map((label, index) => <ColorField key={label} label={label} value={colors.ansi[index]} pick={(color) => edit({ ansi: colors.ansi.with(index, color) })} />)}
      </div>
      <p className="muted">Programs can also send exact colors, which no terminal theme changes. In Claude Code, run <kbd>/theme</kbd> and choose an “ANSI colors only” theme to make it follow these.</p>
    </fieldset>
  );
}
