export const AWAKE_DURATIONS = [1, 2, 3, 4, 6, 8, 'indefinite'] as const;
export type AwakeDuration = typeof AWAKE_DURATIONS[number];

export function awakeLabel(duration: AwakeDuration): string {
  return duration === 'indefinite' ? 'Indefinite' : `${duration}h`;
}
