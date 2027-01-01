// How long Claude needs to take an answer and put the user's own words back. The keys may arrive in bunches over SSH.
const HOLD_MS = 250;
const held = new Map<string, (() => void)[]>();

// While an answer goes into a terminal, everything else typed there waits, so no letter lands inside it.
export function whenFree(terminal: string, type: () => void): void {
  const waiting = held.get(terminal);
  if (waiting) waiting.push(type);
  else type();
}

export function hold(terminal: string): void {
  const waiting: (() => void)[] = [];
  held.set(terminal, waiting);
  setTimeout(function release(): void {
    held.delete(terminal);
    // The next answer in the line holds the terminal again.
    waiting.forEach((type) => whenFree(terminal, type));
  }, HOLD_MS);
}
