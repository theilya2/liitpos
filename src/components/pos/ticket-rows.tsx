import { useId } from "react";
import { formatDiscountAmount, manualDiscountRow } from "@/lib/pos/discount-line";
import { formatILS } from "@/lib/pos/money";
import type { PricedCart } from "@/lib/pos/promo";
import type { Discount } from "@/lib/pos/types";

export function ManualDiscount({ discount, amount }: { discount: Discount; amount: number }) {
  const row = manualDiscountRow(discount, amount);
  if (!row) return null;
  return (
    <div className="flex justify-between gap-3 font-medium text-deal">
      <span className="min-w-0 truncate">{row.name}</span>
      <span className="shrink-0 tabular-nums">{formatDiscountAmount(row.amount)}</span>
    </div>
  );
}

export function PromoRows({ totals }: { totals: PricedCart }) {
  if (totals.hits.length) {
    return totals.hits.map((hit) => (
      <div key={hit.id} className="deal-in flex justify-between gap-3 font-medium text-deal">
        <span className="min-w-0 truncate">מבצע · {hit.name}</span>
        <span className="shrink-0 tabular-nums">{formatILS(hit.amount)}</span>
      </div>
    ));
  }
  if (totals.promoAmount <= 0) return null;
  return (
    <div className="deal-in flex justify-between gap-3 font-medium text-deal">
      <span className="min-w-0 truncate">מבצע{totals.promoLabel ? ` · ${totals.promoLabel}` : ""}</span>
      <span className="shrink-0 tabular-nums">{formatILS(totals.promoAmount)}</span>
    </div>
  );
}

/** Torn lower edge of the paper receipt. */
export function ReceiptEdge() {
  const id = useId();
  return (
    <svg aria-hidden="true" width="100%" height="10" className="block shrink-0">
      <defs>
        <pattern id={id} width="14" height="20" patternUnits="userSpaceOnUse">
          <path d="M0 0L7 10L14 0Z" fill="#ffffff" />
        </pattern>
      </defs>
      <rect width="100%" height="10" fill={`url(#${id})`} />
    </svg>
  );
}
