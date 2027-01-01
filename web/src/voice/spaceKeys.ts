export const DOUBLE_SPACE_INTERVAL_MS = 400;

export function plainDictationKey(event: KeyboardEvent): 'space' | 'enter' | undefined {
  if (event.code !== 'Space' && event.key !== 'Enter') return undefined;
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return undefined;
  return event.code === 'Space' ? 'space' : 'enter';
}
