import { useEffect, useRef, useState, type ReactElement } from 'react';
import { AWAKE_BLOCKED, AWAKE_DURATIONS, awakeLabel, type AwakeState } from './awake.ts';
import { CoffeeIcon } from './icons.tsx';

const LAST_DURATION = AWAKE_DURATIONS.length - 1;
const PUFF_EVERY_MS = 5_000;
const PUFF: Keyframe[] = [
  { transform: 'translateY(0)', opacity: 1 },
  { transform: 'translateY(-3px)', opacity: 0, offset: 0.6 },
  { transform: 'translateY(1.5px)', opacity: 0, offset: 0.61 },
  { transform: 'translateY(0)', opacity: 1 },
];

export function StayAwake({ openPermissions }: { openPermissions: () => void }): ReactElement | null {
  const [state, setState] = useState<AwakeState>({ duration: null, failed: false });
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
      if (next.duration === null) {
        clearTimeout(timer.current);
        setDraft(undefined);
      }
      setState(next);
    });
    void bridge.state().then(function initial(next) {
      if (watching && !updated) setState(next);
    }).catch(function unavailable() { return undefined; });
    return function stop(): void { watching = false; off(); clearTimeout(timer.current); };
  }, []);

  const awake = state.duration !== null;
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
  const on = state.duration !== null;
  const index = draft ?? AWAKE_DURATIONS.indexOf(state.duration ?? 'indefinite');
  const selected = AWAKE_DURATIONS[index] ?? 'indefinite';
  const idle = state.failed ? 'Couldn’t start stay awake' : 'Stay awake';

  function toggle(): void {
    clearTimeout(timer.current);
    setDraft(undefined);
    window.joyAwake?.set(on ? null : 'indefinite');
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
      <button type="button" className="app-utility icon" aria-pressed={on} title={on ? undefined : idle} onClick={toggle}>
        <CoffeeIcon /><span className="app-utility-label">Stay awake</span>
      </button>
      {on && (
        <div className="stayup-menu">
          {state.blocked && <button type="button" className="stayup-warning" title={AWAKE_BLOCKED} onClick={openPermissions}><span aria-hidden="true">!</span><span className="sr-only" role="alert">{AWAKE_BLOCKED}</span></button>}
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
