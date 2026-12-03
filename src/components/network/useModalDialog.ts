import { useCallback, useEffect, type KeyboardEvent, type RefObject } from 'react';

/**
 * Makes `dialog` modal while it is mounted: the page behind (`#root`) is inert,
 * focus moves into the dialog and returns to whatever had it when the dialog
 * closes. Returns the `onKeyDown` handler that keeps Tab inside the dialog.
 *
 * The dialog must render outside `#root` (a portal to `document.body`), or it
 * is made inert with the page.
 */
export function useModalDialog(dialog: RefObject<HTMLElement | null>): (event: KeyboardEvent<HTMLElement>) => void {
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const page = document.getElementById('root');
    const wasInert = page?.inert ?? false;
    if (page) page.inert = true;
    dialog.current?.focus();
    return () => {
      if (page) page.inert = wasInert;
      opener?.focus();
    };
  }, [dialog]);

  return useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      const element = dialog.current;
      if (event.key !== 'Tab' || !element) return;
      const focusable = [...element.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === element)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [dialog],
  );
}
