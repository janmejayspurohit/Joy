/** Percentages, and bytes a second for the network. */
export type Numbers = { cpu: number; ram: number; gpu: number; up: number; down: number };
export type Sample = Numbers & { at: number };

export const LEVELS = ['Healthy', 'Light pressure', 'Heavy pressure'] as const;
export type Pressure = { level: 0 | 1 | 2; reason: string };

/** A tenth below ten, so a speed is always two digits wide and never jumps sideways. */
export function speed(bytes: number): [amount: string, unit: string] {
  const [value, unit] = bytes >= 99_500 ? [bytes / 1e6, 'MB/s'] : [bytes / 1e3, 'kB/s'];
  return [value < 9.95 ? value.toFixed(1) : String(Math.round(value)), unit];
}
