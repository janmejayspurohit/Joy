function recording(): boolean {
  return document.querySelector('.term-dictation-status') !== null;
}

/** Runs `then` at once, or as soon as the dictation going on has ended. Returns a way to cancel. */
export function afterDictation(then: () => void): (() => void) | undefined {
  if (!recording()) {
    then();
    return undefined;
  }
  const observer = new MutationObserver(function dictationFinished() {
    if (recording()) return;
    observer.disconnect();
    then();
  });
  observer.observe(document.body, { subtree: true, childList: true });
  return function cancel(): void { observer.disconnect(); };
}
