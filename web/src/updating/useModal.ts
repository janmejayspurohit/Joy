import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Opens the dialog over everything, and gives the focus back when it goes. */
export function useModal(): RefObject<HTMLDialogElement | null> {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(function open() {
    const element = dialog.current;
    element?.showModal();
    return function restoreFocus(): void { element?.close(); };
  }, []);
  return dialog;
}
