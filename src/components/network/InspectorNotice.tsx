/** Stands in for the block inspector while it loads, after it failed, or while a commitment's block is found: always closable. */
export function InspectorNotice({ text, onClose, onRetry }: { text: string; onClose: () => void; onRetry?: () => void }) {
  const button =
    'rounded-lg border border-neutral-300 dark:border-white/15 px-3 py-1 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-white/10 transition-colors';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Block"
        className="relative flex flex-wrap items-center gap-4 rounded-2xl border border-neutral-200 dark:border-white/[0.09] bg-white dark:bg-neutral-950 px-5 py-4 text-sm text-neutral-800 dark:text-white/80 shadow-2xl max-w-lg"
      >
        <span className="min-w-0 flex-1">{text}</span>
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
    </div>
  );
}
