import { useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { pushToast } from "@/components/pos/toasts";
import { qrSvg } from "@/lib/pos/qr";
import { newReceiptToken, RECEIPT_ORIGIN } from "@/lib/pos/receipt-link";
import { usePos } from "@/lib/pos/store";

/** Owner switch for ordering from the customer's phone, with the link and a QR to print. */
export function OrderingAdmin() {
  const ordering = usePos((state) => state.settings.ordering === true);
  const token = usePos((state) => state.settings.orderToken ?? "");
  const updateSettings = usePos((state) => state.updateSettings);
  const [confirmNew, setConfirmNew] = useState(false);
  const url = token ? `${RECEIPT_ORIGIN}/o/${token}` : "";

  function toggle() {
    if (ordering) {
      updateSettings({ ordering: false });
      return;
    }
    updateSettings({ ordering: true, orderToken: token || newReceiptToken() });
  }

  return (
    <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
      <h2 className="text-base font-semibold">הזמנה מהנייד</h2>
      <p className="mt-1 text-sm text-pretty text-muted">
        לקוחות סורקים קוד, מזמינים מהתפריט של הקיוסק ומשלמים באיסוף. ההזמנות מגיעות למסך המטבח
        ולקופה, וצריך קופה מחוברת לאינטרנט.
      </p>
      <button
        type="button"
        role="switch"
        aria-checked={ordering}
        onClick={toggle}
        className={`mt-3 min-h-12 w-full rounded-xl px-3 py-2 text-sm font-semibold ${ordering ? "bg-pine-soft text-pine" : "bg-paper ring-1 ring-line"}`}
      >
        {ordering ? "פתוח להזמנות · לחיצה סוגרת" : "סגור להזמנות · לחיצה פותחת"}
      </button>
      {ordering && url ? (
        <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(url))}`}
            alt="קוד QR להזמנה"
            className="h-40 w-40 rounded-xl bg-white p-1 ring-1 ring-line"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="break-all rounded-xl bg-paper p-2 text-xs ring-1 ring-line" dir="ltr">
              {url}
            </p>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(url).then(
                  () => pushToast("הקישור הועתק"),
                  () => pushToast("לא הצלחנו להעתיק. אפשר לסמן ולהעתיק ידנית."),
                );
              }}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-paper text-sm ring-1 ring-line"
            >
              <Copy className="size-4" />
              העתקת קישור
            </button>
            {confirmNew ? (
              <div className="rounded-xl bg-copper-soft p-2 text-xs text-copper">
                <p>הקישור והקוד הישנים יפסיקו לעבוד. צריך להדפיס קוד חדש.</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmNew(false)}
                    className="h-10 flex-1 rounded-lg bg-surface ring-1 ring-line"
                  >
                    ביטול
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateSettings({ orderToken: newReceiptToken() });
                      setConfirmNew(false);
                      pushToast("נוצר קישור חדש");
                    }}
                    className="h-10 flex-1 rounded-lg bg-copper font-semibold text-white"
                  >
                    קישור חדש
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmNew(true)}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm text-muted"
              >
                <RefreshCw className="size-4" />
                החלפת קישור
              </button>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
