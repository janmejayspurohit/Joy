export const AWAKE_DURATIONS = [1, 2, 3, 4, 6, 8, 'indefinite'] as const;
export type AwakeDuration = typeof AWAKE_DURATIONS[number];
export type AwakeState = { duration: AwakeDuration | null; failed: boolean; blocked?: boolean };

export const AWAKE_BLOCKED = 'Teams will show you away. Joy needs a permission. Click to fix it.';

export function awakeLabel(duration: AwakeDuration): string {
  return duration === 'indefinite' ? 'Indefinite' : `${duration}h`;
}
