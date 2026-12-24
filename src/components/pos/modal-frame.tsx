import { DialogLayer } from "@/components/pos/dialog-layer";
import type { FormEvent, ReactNode } from "react";
import { X } from "lucide-react";
import { useDialog } from "@/components/pos/use-dialog";

/**
 * Backdrop plus dialog surface with the shared behaviour: a large X in the corner,
 * Android Back closes it, and with a keyboard Escape too.
 * Pass onSubmit to render the surface as a form. Forms keep the backdrop inert so a
 * stray touch never throws away what was typed; other sheets close on a backdrop tap.
 */
export function ModalFrame({
  onClose,
  onSubmit,
  label,
  labelledBy,
  className,
  zIndex = "z-40",
  showClose = true,
  dismissOnBackdrop,
  children,
}: {
  onClose: () => void;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  label?: string;
  labelledBy?: string;
  className: string;
  zIndex?: string;
  /** Leave off only when the content already has its own X. */
  showClose?: boolean;
  /** Defaults to true for plain sheets and false for forms. */
  dismissOnBackdrop?: boolean;
  children: ReactNode;
}) {
  const backdropCloses = dismissOnBackdrop ?? !onSubmit;
  const ref = useDialog<HTMLElement>(onClose);
  const shared = {
    role: "dialog" as const,
    "aria-modal": true,
    "aria-label": labelledBy ? undefined : label,
    "aria-labelledby": labelledBy,
    className: `${className} relative outline-none`,
  };
  const close = showClose ? (
    <button type="button" onClick={onClose} aria-label="סגירה" className="absolute end-3 top-3 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-paper ring-1 ring-line">
      <X className="size-5" aria-hidden="true" />
    </button>
  ) : null;
  return (
    <DialogLayer
      className={zIndex}
      role="presentation"
      onClick={(event) => {
        if (backdropCloses && event.target === event.currentTarget) onClose();
      }}
    >
      {onSubmit ? (
        <form ref={ref as React.RefObject<HTMLFormElement>} {...shared} onSubmit={onSubmit}>
          {close}
          {children}
        </form>
      ) : (
        <div ref={ref as React.RefObject<HTMLDivElement>} {...shared}>
          {close}
          {children}
        </div>
      )}
    </DialogLayer>
  );
}
