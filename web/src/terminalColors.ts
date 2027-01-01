import type { TerminalColors } from '../../core/settings.ts';
import type { Resolved } from './themes.ts';

const XTERM = '#2e3436 #cc0000 #4e9a06 #c4a000 #3465a4 #75507b #06989a #d3d7cf #555753 #ef2929 #8ae234 #fce94f #729fcf #ad7fa8 #34e2e2 #eeeeec';
const ANSI_NAMES = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'];
export const ANSI_LABELS = [...ANSI_NAMES, ...ANSI_NAMES.map((name) => `Bright ${name.toLowerCase()}`)];

function scheme(label: string, base: string, ansi: string): { label: string; colors: TerminalColors } {
  const [background, foreground, cursor, selection] = base.split(' ');
  return { label, colors: { background, foreground, cursor, selection, ansi: ansi.split(' ') } };
}

export const TERMINAL_SCHEMES: Record<string, { label: string; colors: TerminalColors }> = {
  iterm: scheme('iTerm Classic', '#000000 #bbbbbb #bbbbbb #4d4d4d', '#000000 #bb0000 #00bb00 #bbbb00 #0000bb #bb00bb #00bbbb #bbbbbb #555555 #ff5555 #55ff55 #ffff55 #5555ff #ff55ff #55ffff #ffffff'),
  krishna: scheme('Krishna Blue', '#0a2463 #ffffff #f2c230 #25479b', '#143785 #ff7a85 #7be38b #f2c230 #8fb4ff #d7a6ff #7fe0f0 #d6e4ff #8fa5dc #ff9ba3 #a2f0ad #ffd966 #b5ccff #e6c6ff #a8ecf7 #ffffff'),
  tokyo: scheme('Tokyo Night', '#1a1b26 #c0caf5 #c0caf5 #283457', '#15161e #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #a9b1d6 #565f89 #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #c0caf5'),
  dracula: scheme('Dracula', '#282a36 #f8f8f2 #f8f8f2 #44475a', '#21222c #ff5555 #50fa7b #f1fa8c #bd93f9 #ff79c6 #8be9fd #f8f8f2 #6272a4 #ff6e6e #69ff94 #ffffa5 #d6acff #ff92df #a4ffff #ffffff'),
  onedark: scheme('One Dark', '#282c34 #abb2bf #528bff #3e4451', '#282c34 #e06c75 #98c379 #e5c07b #61afef #c678dd #56b6c2 #abb2bf #5c6370 #e06c75 #98c379 #e5c07b #61afef #c678dd #56b6c2 #ffffff'),
  catppuccin: scheme('Catppuccin Mocha', '#1e1e2e #cdd6f4 #f5e0dc #45475a', '#45475a #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #bac2de #585b70 #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #a6adc8'),
  gruvbox: scheme('Gruvbox Dark', '#282828 #ebdbb2 #ebdbb2 #504945', '#282828 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #a89984 #928374 #fb4934 #b8bb26 #fabd2f #83a598 #d3869b #8ec07c #ebdbb2'),
  nord: scheme('Nord', '#2e3440 #d8dee9 #d8dee9 #434c5e', '#3b4252 #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #88c0d0 #e5e9f0 #4c566a #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #8fbcbb #eceff4'),
  monokai: scheme('Monokai', '#272822 #f8f8f2 #f8f8f0 #49483e', '#272822 #f92672 #a6e22e #f4bf75 #66d9ef #ae81ff #a1efe4 #f8f8f2 #75715e #f92672 #a6e22e #f4bf75 #66d9ef #ae81ff #a1efe4 #f9f8f5'),
  // Solarized's own bright black is its background, which would hide the dim text agents print.
  solarized: scheme('Solarized Dark', '#002b36 #839496 #839496 #073642', '#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #eee8d5 #586e75 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3'),
  solarizedLight: scheme('Solarized Light', '#fdf6e3 #657b83 #657b83 #eee8d5', '#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #93a1a1 #93a1a1 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #002b36'),
  github: scheme('GitHub Dark', '#0d1117 #e6edf3 #2f81f7 #264f78', '#484f58 #ff7b72 #3fb950 #d29922 #58a6ff #bc8cff #39c5cf #b1bac4 #6e7681 #ffa198 #56d364 #e3b341 #79c0ff #d2a8ff #56d4dd #ffffff'),
  githubLight: scheme('GitHub Light', '#ffffff #1f2328 #0969da #b6d7ff', '#24292f #cf222e #116329 #4d2d00 #0969da #8250df #1b7c83 #6e7781 #57606a #a40e26 #1a7f37 #633c01 #218bff #a475f9 #3192aa #8c959f'),
};

function mix(top: string, under: string, share: number): string {
  const channel = (hex: string, at: number): number => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5].map((at) => Math.round(channel(top, at) * share + channel(under, at) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
}

function matchingJoy({ dark, palette, accent, tint }: Resolved): TerminalColors {
  const ansi = XTERM.split(' ');
  ansi[8] = palette.ink3;
  return { background: palette.sunken, foreground: palette.ink, cursor: accent, selection: mix(tint, palette.sunken, dark ? 0.17 : 0.2), ansi };
}

/** The scheme that replaces Joy's own colors, if one is chosen. */
export function chosenScheme(name?: string, custom?: TerminalColors): TerminalColors | undefined {
  return name === 'custom' && custom ? custom : TERMINAL_SCHEMES[name ?? '']?.colors;
}

export function terminalColors(theme: Resolved, name?: string, custom?: TerminalColors): TerminalColors {
  return chosenScheme(name, custom) ?? matchingJoy(theme);
}

export function xtermTheme({ background, foreground, cursor, selection, ansi }: TerminalColors): Record<string, string> {
  const [black, red, green, yellow, blue, magenta, cyan, white, brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite] = ansi;
  return {
    background, foreground, cursor, cursorAccent: background, selectionBackground: selection, overviewRulerBorder: background,
    black, red, green, yellow, blue, magenta, cyan, white, brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite,
  };
}
