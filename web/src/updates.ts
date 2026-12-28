import { useEffect, useState } from 'react';

export type UpdateStatus = 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'installing' | 'failed';
export type UpdateState = { version: string; asked: boolean; status: UpdateStatus; next?: string; percent?: number; size?: number; problem?: string };

/** How far a download is, in percent. Nothing when there is none. */
export function downloaded(state: UpdateState | undefined): number | undefined {
  return state?.status === 'downloading' ? state.percent ?? 0 : undefined;
}

export function useUpdateState(): UpdateState | undefined {
  const [state, setState] = useState<UpdateState>();
  useEffect(function follow() {
    const updates = window.joyUpdates;
    void updates?.state().then((current) => setState((latest) => latest ?? current));
    return updates?.onState(setState);
  }, []);
  return state;
}
