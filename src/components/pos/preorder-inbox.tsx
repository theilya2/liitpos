import { useNavigate } from "@tanstack/react-router";
import { Smartphone } from "lucide-react";
import { pushToast } from "@/components/pos/toasts";
import { formatILS } from "@/lib/pos/money";
import { PREORDER_LABEL, preorderLabel } from "@/lib/pos/preorder";
import { usePos } from "@/lib/pos/store";
import { useOpenPreOrders } from "@/components/pos/use-preorders";

/** Phone orders waiting at the register: accept, mark ready, then charge at pickup. */
export function PreOrderInbox() {
  const open = useOpenPreOrders();
  const setStatus = usePos((state) => state.setPreOrderStatus);
  const charge = usePos((state) => state.chargePreOrder);
  const navigate = useNavigate();
  if (!open.length) return null;
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-muted">
        <Smartphone className="size-4" />
        הזמנות מהנייד · {open.length}
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
        {open.map((order) => (
          <article
            key={order.id}
            className={`flex flex-col rounded-2xl bg-surface p-3 ${order.status === "new" ? "ring-2 ring-pine" : order.status === "ready" ? "ring-2 ring-[#12b886]" : "ring-1 ring-line"}`}
          >
            <header className="flex items-baseline justify-between gap-2">
              <span className="text-3xl font-bold tabular-nums">{preorderLabel(order)}</span>
              <span className="text-end text-xs text-muted">
                <span className="block font-semibold text-ink">{order.name}</span>
                <span className="block">
                  {order.pickupAt ? `איסוף ${order.pickupAt}` : "מהר ככל האפשר"} ·{" "}
                  {PREORDER_LABEL[order.status]}
                </span>
              </span>
            </header>
            <ul className="mt-2 flex-1 space-y-1 border-t border-line pt-2 text-sm">
              {order.lines.map((line, index) => (
                <li key={index}>
                  <span className="font-semibold tabular-nums">{line.qty}×</span> {line.name}
                </li>
              ))}
            </ul>
            {order.note ? (
              <p className="mt-2 rounded-lg bg-paper p-2 text-xs">{order.note}</p>
            ) : null}
            <p className="mt-2 text-sm tabular-nums text-muted">לתשלום: {formatILS(order.total)}</p>
            <div className="mt-2 flex gap-2">
              {order.status === "new" ? (
                <>
                  <button
                    type="button"
                    onClick={() => setStatus(order.id, "rejected")}
                    className="h-12 rounded-xl bg-paper px-3 text-sm ring-1 ring-line"
                  >
                    דחייה
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatus(order.id, "accepted")}
                    className="h-12 flex-1 rounded-xl bg-pine font-semibold text-pine-ink"
                  >
                    אישור
                  </button>
                </>
              ) : null}
              {order.status === "accepted" ? (
                <button
                  type="button"
                  onClick={() => setStatus(order.id, "ready")}
                  className="h-12 flex-1 rounded-xl bg-[#12b886] font-semibold text-white"
                >
                  מוכנה
                </button>
              ) : null}
              {order.status !== "new" ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!charge(order.id)) {
                      pushToast("יש כבר פריטים בעגלה. מסיימים או מנקים אותה קודם.");
                      return;
                    }
                    void navigate({ to: "/" });
                  }}
                  className={`h-12 rounded-xl px-3 text-sm font-semibold ${order.status === "ready" ? "flex-1 bg-pine text-pine-ink" : "bg-paper ring-1 ring-line"}`}
                >
                  לתשלום
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
