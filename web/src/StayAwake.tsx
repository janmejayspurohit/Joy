import { useEffect, useRef, useState, type ReactElement } from 'react';
import { AWAKE_DURATIONS, awakeLabel, type AwakeDuration } from './awake.ts';
import { CoffeeIcon } from './icons.tsx';

const LAST_DURATION = AWAKE_DURATIONS.length - 1;
const PUFF_EVERY_MS = 5_000;
const PUFF: Keyframe[] = [
  { transform: 'translateY(0)', opacity: 1 },
  { transform: 'translateY(-3px)', opacity: 0, offset: 0.6 },
  { transform: 'translateY(1.5px)', opacity: 0, offset: 0.61 },
  { transform: 'translateY(0)', opacity: 1 },
];

export function StayAwake(): ReactElement | null {
  const [duration, setDuration] = useState<AwakeDuration | null>(null);
  const [draft, setDraft] = useState<number>();
  const timer = useRef<number>(undefined);
  const control = useRef<HTMLDivElement>(null);
  useEffect(function watch() {
    const bridge = window.joyAwake;
    if (!bridge) return undefined;
    let updated = false;
    let watching = true;
    const off = bridge.onState(function changed(next) {
      updated = true;
      if (next === null) {
        clearTimeout(timer.current);
        setDraft(undefined);
      }
      setDuration(next);
    });
    void bridge.state().then(function initial(next) {
      if (watching && !updated) setDuration(next);
    }).catch(function unavailable() { return undefined; });
    return function stop(): void { watching = false; off(); clearTimeout(timer.current); };
  }, []);

  const awake = duration !== null;
  useEffect(function puffSteam() {
    if (!awake) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let animation: Animation | undefined;
    function puff(): void {
      if (still.matches || document.hidden) return;
      animation = control.current?.querySelector('.steam')?.animate(PUFF, {
        duration: 2_000,
        easing: 'ease-in-out',
      });
    }
    puff();
    const every = window.setInterval(puff, PUFF_EVERY_MS);
    return function cleanup(): void {
      window.clearInterval(every);
      animation?.cancel();
    };
  }, [awake]);

  if (!window.joyAwake) return null;
  const index = draft ?? AWAKE_DURATIONS.indexOf(duration ?? 'indefinite');
  const selected = AWAKE_DURATIONS[index] ?? 'indefinite';

  function toggle(): void {
    clearTimeout(timer.current);
    setDraft(undefined);
    window.joyAwake?.set(awake ? null : 'indefinite');
  }

  function slide(next: number): void {
    setDraft(next);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(function apply() {
      window.joyAwake?.set(AWAKE_DURATIONS[next] ?? 'indefinite', true);
      setDraft(undefined);
    }, 350);
  }

  return (
    <div ref={control} className="stayup"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        (document.activeElement as HTMLElement | null)?.blur();
      }}>
      <button type="button" className="icon" aria-pressed={awake} title={awake ? undefined : 'Stay awake'} onClick={toggle}>
        <CoffeeIcon /><span className="sr-only">Stay awake</span>
      </button>
      {awake && (
        <div className="stayup-menu">
          <div className="stayup-panel">
            <span className="stayup-marks" aria-hidden="true">
              {AWAKE_DURATIONS.map((duration, step) => <span key={duration} data-selected={step === index}>{duration === 'indefinite' ? '∞' : awakeLabel(duration)}</span>).reverse()}
            </span>
            <label className="sr-only" htmlFor="stayup-duration">Stay awake duration</label>
            <input className="stayup-slider" id="stayup-duration" type="range" min="0" max={LAST_DURATION} step="1" value={index} aria-valuetext={awakeLabel(selected)} onChange={(e) => slide(e.currentTarget.valueAsNumber)} />
          </div>
        </div>
      )}
    </div>
  );
}
