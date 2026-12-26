const CADENCES = [
  { size: 'spark', min: 10_000, max: 15_000, duration: 210 },
  { size: 'surge', min: 15_000, max: 30_000, duration: 430 },
] as const;

type ActiveStrike = { size: typeof CADENCES[number]['size']; direction: number; progress: number };
type Cadence = { next: number; started: number | null; direction: number };

export class StrikeClock {
  #cadences: Cadence[];
  #random: () => number;

  constructor(now: number, random: () => number = Math.random) {
    this.#random = random;
    this.#cadences = CADENCES.map(({ min, max }) => ({ next: this.#next(now, min, max), started: null, direction: 0 }));
  }

  update(now: number): ActiveStrike[] {
    return CADENCES.flatMap(({ size, min, max, duration }, index) => {
      const cadence = this.#cadences[index];
      if (now >= cadence.next) {
        cadence.next = this.#next(now, min, max);
        cadence.started = now;
        cadence.direction = this.#random() * 100;
      }
      if (cadence.started === null) return [];
      const progress = (now - cadence.started) / duration;
      return progress < 1 ? [{ size, direction: cadence.direction, progress }] : [];
    });
  }

  #next(now: number, min: number, max: number): number {
    return now + min + this.#random() * (max - min);
  }
}
