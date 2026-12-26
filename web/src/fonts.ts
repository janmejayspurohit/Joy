export const TERMINAL_FONTS: Record<string, { label: string; stack: string; weights: number[] }> = {
  ptmono: { label: 'PT Mono (default)', stack: '"PT Mono", Menlo, monospace', weights: [400, 700] },
  ubuntu: { label: 'Ubuntu Mono', stack: '"Ubuntu Mono", Menlo, monospace', weights: [400, 700] },
  menlo: { label: 'Menlo', stack: 'Menlo, monospace', weights: [400, 700] },
  monaco: { label: 'Monaco', stack: 'Monaco, Menlo, monospace', weights: [400, 700] },
  jetbrains: { label: 'JetBrains Mono', stack: '"JetBrains Mono Variable", Menlo, monospace', weights: [100, 200, 300, 400, 500, 600, 700, 800] },
  geist: { label: 'Geist Mono', stack: '"Geist Mono", Menlo, monospace', weights: [100, 200, 300, 400, 500, 600, 700, 800, 900] },
  sourcecode: { label: 'Source Code Pro', stack: '"Source Code Pro", Menlo, monospace', weights: [200, 300, 400, 500, 600, 700, 800, 900] },
  firacode: { label: 'Fira Code', stack: '"Fira Code", Menlo, monospace', weights: [300, 400, 500, 600, 700] },
  plex: { label: 'IBM Plex Mono', stack: '"IBM Plex Mono", Menlo, monospace', weights: [100, 200, 300, 400, 500, 600, 700] },
  cascadia: { label: 'Cascadia Code', stack: '"Cascadia Code", Menlo, monospace', weights: [200, 300, 400, 500, 600, 700] },
  andale: { label: 'Andale Mono', stack: '"Andale Mono", Menlo, monospace', weights: [400, 700] },
  courier: { label: 'Courier New', stack: '"Courier New", Menlo, monospace', weights: [400, 700] },
};

export const TERMINAL_SIZES = [11, 12, 13, 14, 15, 16, 17, 18, 20];

export const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi-bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black',
};

export type Typeface = { family: string; size: number; weight: number; boldWeight: number; weights: number[] };

// A font without the chosen weight uses its nearest one, so the choice survives a change of font.
export function terminalTypeface(font = 'ptmono', size = 13, weight = 400): Typeface {
  const { stack, weights } = TERMINAL_FONTS[font] ?? TERMINAL_FONTS.ptmono;
  const nearest = weights.reduce((best, next) => (Math.abs(next - weight) < Math.abs(best - weight) ? next : best));
  return { family: stack, size, weight: nearest, boldWeight: nearest < 700 ? 700 : weights[weights.length - 1], weights };
}

// xterm keeps the first width it measures for each style, so every style has to be ready before it draws.
export async function loadTerminalFont({ family, size, weight, boldWeight }: Typeface): Promise<void> {
  const styles = [weight, boldWeight].flatMap((value) => [`${value}`, `italic ${value}`]);
  await Promise.allSettled(styles.map((style) => document.fonts.load(`${style} ${size}px ${family}`)));
}
