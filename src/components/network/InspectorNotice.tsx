import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalDialog } from './useModalDialog';

/**
 * Stands in for the block inspector while it loads, after it failed, or while a
 * commitment's block is found, and stays up when there is no block to open. A
 * modal like the inspector: it takes focus, keeps Tab inside, closes on Escape,
 * and announces its text, which changes while it stays open.
 */
export function InspectorNotice({ text, onClose, onRetry }: { text: string; onClose: () => void; onRetry?: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const trapTab = useModalDialog(dialog);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && event.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const button =
    'rounded-lg border border-neutral-300 dark:border-white/15 px-3 py-1 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-white/10 transition-colors';
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Block"
        tabIndex={-1}
        onKeyDown={trapTab}
        className="relative flex flex-wrap items-center gap-4 rounded-2xl border border-neutral-200 dark:border-white/[0.09] bg-white dark:bg-neutral-950 px-5 py-4 text-sm text-neutral-800 dark:text-white/80 shadow-2xl max-w-lg outline-none"
      >
        <span className="min-w-0 flex-1" aria-live="polite">
          {text}
        </span>
        <span className="flex gap-2">
          {onRetry && (
            <button type="button" onClick={onRetry} className={button}>
              Retry
            </button>
          )}
          <button type="button" onClick={onClose} className={button}>
            Close
          </button>
        </span>
      </div>
    </div>,
    document.body,
  );
}
