import type { FormEvent, ReactNode } from "react";
import { useDialog } from "@/components/pos/use-dialog";

/**
 * Backdrop plus dialog surface with the shared keyboard behaviour
 * (Escape closes, focus stays inside, focus returns to the opener).
 * Pass onSubmit to render the surface as a form.
 */
export function ModalFrame({
  onClose,
  onSubmit,
  label,
  labelledBy,
  className,
  zIndex = "z-40",
  children,
}: {
  onClose: () => void;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  label?: string;
  labelledBy?: string;
  className: string;
  zIndex?: string;
  children: ReactNode;
}) {
  const ref = useDialog<HTMLElement>(onClose);
  const shared = {
    role: "dialog" as const,
    "aria-modal": true,
    "aria-label": labelledBy ? undefined : label,
    "aria-labelledby": labelledBy,
    className: `${className} outline-none`,
  };
  return (
    <div className={`fixed inset-0 ${zIndex} flex items-end justify-center bg-ink/40 sm:items-center`} role="presentation">
      {onSubmit ? (
        <form ref={ref as React.RefObject<HTMLFormElement>} {...shared} onSubmit={onSubmit}>
          {children}
        </form>
      ) : (
        <div ref={ref as React.RefObject<HTMLDivElement>} {...shared}>
          {children}
        </div>
      )}
    </div>
  );
}
