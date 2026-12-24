import { useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { useDialog } from "@/components/pos/use-dialog";

export function Overlay({
  title,
  onClose,
  footer,
  dismissOnBackdrop = true,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Tap outside closes. Off for the pay sheet, where a stray touch must not drop a payment in progress. */
  dismissOnBackdrop?: boolean;
  /** Main actions. They stay pinned under the scrolling content, so the cashier never scrolls to finish. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useDialog<HTMLDivElement>(onClose);
  const titleId = useId();

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 sm:items-center"
      role="presentation"
      onClick={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full min-h-0 w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-surface text-ink shadow-none outline-none sm:max-w-xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="flex h-12 w-12 items-center justify-center rounded-full bg-paper">
            <X className="size-5" />
          </button>
        </div>
        <div className="scroll-pane min-h-0 flex-1 p-4">{children}</div>
        {footer ? <div className="sheet-footer shrink-0 space-y-2 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,var(--inset-bottom))]">{footer}</div> : null}
      </div>
    </div>
  );
}
