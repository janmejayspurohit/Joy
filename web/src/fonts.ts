export const TERMINAL_FONTS: Record<string, { label: string; stack: string }> = {
  ptmono: { label: 'PT Mono (default)', stack: '"PT Mono", Menlo, monospace' },
  ubuntu: { label: 'Ubuntu Mono', stack: '"Ubuntu Mono", Menlo, monospace' },
  menlo: { label: 'Menlo', stack: 'Menlo, monospace' },
  monaco: { label: 'Monaco', stack: 'Monaco, Menlo, monospace' },
  jetbrains: { label: 'JetBrains Mono', stack: '"JetBrains Mono Variable", Menlo, monospace' },
  geist: { label: 'Geist Mono', stack: '"Geist Mono", Menlo, monospace' },
  sourcecode: { label: 'Source Code Pro', stack: '"Source Code Pro", Menlo, monospace' },
  firacode: { label: 'Fira Code', stack: '"Fira Code", Menlo, monospace' },
  plex: { label: 'IBM Plex Mono', stack: '"IBM Plex Mono", Menlo, monospace' },
  cascadia: { label: 'Cascadia Code', stack: '"Cascadia Code", Menlo, monospace' },
  andale: { label: 'Andale Mono', stack: '"Andale Mono", Menlo, monospace' },
  courier: { label: 'Courier New', stack: '"Courier New", Menlo, monospace' },
};

export const TERMINAL_SIZES = [11, 12, 13, 14, 15, 16, 17, 18, 20];

export const terminalStack = (key?: string): string => (TERMINAL_FONTS[key ?? ''] ?? TERMINAL_FONTS.ptmono).stack;

// xterm keeps the first width it measures for each style, so every style has to be ready before it draws.
export async function loadTerminalFont(font: string, size: number): Promise<void> {
  await Promise.allSettled(['', 'bold ', 'italic ', 'italic bold '].map((style) => document.fonts.load(`${style}${size}px ${font}`)));
}
