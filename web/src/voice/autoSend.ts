export type DictationEnd = { initial: string; latest: string; discard: boolean; failed: boolean };

export function autoSendText({ initial, latest, discard, failed }: DictationEnd): string | undefined {
  return discard || failed || latest.trim() === initial.trim() ? undefined : latest;
}
