/** Percentages, and bytes a second for the network. */
export type Numbers = { cpu: number; ram: number; gpu: number; up: number; down: number };
export type Sample = Numbers & { at: number };

export type Cause = 'memory' | 'cpu' | 'heat' | 'gpu';
export type Pressure = { level: 0 | 1 | 2; cause?: Cause };

const HIGH_PERCENT = 85;
const BUSY: Record<Cause, string> = { memory: 'Memory is climbing fast', cpu: 'The CPU is at full burn', heat: 'The Mac feels the sun', gpu: 'The GPU is painting like crazy' };
const HEAVY: Partial<typeof BUSY> = { memory: 'Memory is flooding', cpu: 'The CPU is throwing lightning', heat: 'The Mac is a desert at noon' };

/** Judges the number as it is shown, so 85% is never red and 86% always is. */
export function isHigh(percent: number): boolean {
  return Math.round(percent) > HIGH_PERCENT;
}

export function words({ level, cause }: Pressure): [title: string, hint?: string] {
  if (level === 0 || !cause) return ['Chilling', 'Give me more.'];
  return level === 1 ? ['Engines lit', BUSY[cause]] : ['Perfect storm!', HEAVY[cause]];
}

/** A tenth below ten, so a speed is always two digits wide and never jumps sideways. */
export function speed(bytes: number): [amount: string, unit: string] {
  const [value, unit] = bytes >= 99_500 ? [bytes / 1e6, 'MB/s'] : [bytes / 1e3, 'kB/s'];
  return [value < 9.95 ? value.toFixed(1) : String(Math.round(value)), unit];
}
