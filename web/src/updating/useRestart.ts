import { useEffect, useState } from 'react';
import type { AppIcon } from '../../../core/settings.ts';
import { afterDictation } from '../voice/afterDictation.ts';

/** The end of an update someone asked for, in seconds: the picture turns faster and faster, then leaves, and Joy restarts. */
export const ENDINGS: Record<AppIcon, { spin: number; leave: number }> = { sharingan: { spin: 1.5, leave: 0.35 }, rasengan: { spin: 1.2, leave: 0.9 } };

/** Restarts Joy once its picture is gone. Returns whether the picture is leaving. */
export function useRestart(finishes: boolean, icon: AppIcon = 'sharingan'): boolean {
  const [leaving, setLeaving] = useState(false);
  useEffect(function spinLeaveInstall() {
    if (!finishes) return undefined;
    const { spin, leave } = ENDINGS[icon];
    let cancelWait: (() => void) | undefined;
    let timer = window.setTimeout(function spun() {
      cancelWait = afterDictation(function go() {
        setLeaving(true);
        timer = window.setTimeout(() => window.joyUpdates?.install(), leave * 1000);
      });
    }, spin * 1000);
    return function cancel(): void {
      window.clearTimeout(timer);
      cancelWait?.();
      setLeaving(false);
    };
  }, [finishes, icon]);
  return leaving;
}
