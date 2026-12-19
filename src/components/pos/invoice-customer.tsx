import { useEffect, useState } from "react";
import { ALLOCATION_THRESHOLD, cleanAllocationNo, validIsraeliId } from "@/lib/pos/invoice";
import { formatILS } from "@/lib/pos/money";
import { invoiceBlocker, usePos } from "@/lib/pos/store";
import { syncNow } from "@/lib/pos/sync";

const field = "h-12 w-full rounded-xl bg-surface px-3 text-sm ring-1 ring-line";

/**
 * Buyer details for the tax invoice of the sale being paid. Folded by default:
 * a retail customer needs nothing here. A business customer adds name and
 * ח.פ. / ע.מ., and above the allocation threshold the מספר הקצאה.
 */
export function InvoiceCustomerFields({ net }: { net: number }) {
  const stored = usePos((state) => state.invoiceCustomer);
  const storedAllocation = usePos((state) => state.invoiceAllocation);
  const setInvoiceCustomer = usePos((state) => state.setInvoiceCustomer);
  const [open, setOpen] = useState(Boolean(stored));
  const [name, setName] = useState(stored?.name ?? "");
  const [taxId, setTaxId] = useState(stored?.taxId ?? "");
  const [address, setAddress] = useState(stored?.address ?? "");
  const [allocation, setAllocation] = useState(storedAllocation);

  useEffect(() => {
    if (!open) return;
    setInvoiceCustomer({ name, taxId, address }, allocation);
  }, [open, name, taxId, address, allocation, setInvoiceCustomer]);

  const digits = taxId.replace(/\D/g, "");
  const badId = digits.length > 0 && !validIsraeliId(digits);
  const needsAllocation = digits.length > 0 && net > ALLOCATION_THRESHOLD;
  const missingAllocation = needsAllocation && !cleanAllocationNo(allocation);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-3 min-h-12 w-full rounded-2xl bg-paper px-3 text-sm ring-1 ring-line">
        חשבונית על שם לקוח עסקי
      </button>
    );
  }

  return (
    <div className="mt-3 space-y-2 rounded-2xl bg-paper p-3 ring-1 ring-line">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">פרטי הלקוח בחשבונית</p>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setName("");
            setTaxId("");
            setAddress("");
            setAllocation("");
            setInvoiceCustomer(null);
          }}
          className="h-12 rounded-xl px-3 text-sm text-copper"
        >
          ביטול
        </button>
      </div>
      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="שם העסק או הלקוח" aria-label="שם הלקוח" className={field} />
      <input
        value={taxId}
        onChange={(event) => setTaxId(event.target.value.replace(/[^\d]/g, "").slice(0, 9))}
        inputMode="numeric"
        placeholder="ח.פ. / עוסק מורשה"
        aria-label="ח.פ. או מספר עוסק מורשה"
        className={field}
        dir="ltr"
      />
      {badId ? <p className="text-xs text-copper">המספר לא עובר בדיקת ספרת ביקורת. כדאי לבדוק אותו מול הלקוח.</p> : null}
      <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="כתובת (לא חובה)" aria-label="כתובת הלקוח" className={field} />
      {needsAllocation ? (
        <>
          <input
            value={allocation}
            onChange={(event) => setAllocation(event.target.value.replace(/[^\d]/g, "").slice(0, 20))}
            inputMode="numeric"
            placeholder="מספר הקצאה"
            aria-label="מספר הקצאה מחשבוניות ישראל"
            className={field}
            dir="ltr"
          />
          <p className={`text-xs ${missingAllocation ? "text-copper" : "text-muted"}`}>
            מעל {formatILS(ALLOCATION_THRESHOLD)} לפני מע״מ הלקוח העסקי צריך מספר הקצאה מחשבוניות ישראל כדי לקזז את המע״מ. מבקשים אותו באזור האישי ברשות המסים לפני החיוב.
          </p>
        </>
      ) : null}
    </div>
  );
}

/** Shown instead of the payment buttons until a newly paired register knows where its invoice numbering continues. */
export function SeriesWaitingNotice() {
  const blocked = usePos(invoiceBlocker);
  useEffect(() => {
    if (blocked) void syncNow();
  }, [blocked]);
  if (!blocked) return null;
  return (
    <div className="mt-4 rounded-2xl bg-copper-soft p-3 text-sm">
      <p>{blocked}</p>
      <button type="button" onClick={() => void syncNow()} className="mt-2 h-12 w-full rounded-xl bg-surface text-sm font-semibold ring-1 ring-line">
        לבדוק שוב
      </button>
    </div>
  );
}
