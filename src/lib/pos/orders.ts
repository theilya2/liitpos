import { normalizeIsraeliMobile } from "@/lib/pos/phone";
import { buildConfiguredLine, hasEnough } from "@/lib/pos/options";
import type { CartLine, PrepStatus, Product, Sale } from "@/lib/pos/types";

/** Orders older than this are not shown on the kitchen or pickup screens. */
export const ORDER_WINDOW_MS = 6 * 60 * 60 * 1000;
/** A ready order leaves the pickup board after this long, even if nobody marked it collected. */
export const READY_LINGER_MS = 15 * 60 * 1000;
/** Minutes after which a ticket in the kitchen turns orange, then red. */
export const LATE_MIN = 8;
export const VERY_LATE_MIN = 15;

export const PREP_LABEL: Record<PrepStatus, string> = {
  new: "חדשה",
  preparing: "בהכנה",
  ready: "מוכנה",
  done: "נמסרה",
};

/** The button on a kitchen ticket moves it one step forward. */
export function nextPrep(status: PrepStatus): PrepStatus | null {
  if (status === "new") return "preparing";
  if (status === "preparing") return "ready";
  if (status === "ready") return "done";
  return null;
}

export function prevPrep(status: PrepStatus): PrepStatus | null {
  if (status === "preparing") return "new";
  if (status === "ready") return "preparing";
  if (status === "done") return "ready";
  return null;
}

export const NEXT_LABEL: Record<PrepStatus, string> = {
  new: "מתחילים",
  preparing: "מוכן",
  ready: "נמסר",
  done: "",
};

function stamp(value: string | undefined): number {
  const ms = Date.parse(value ?? "");
  return Number.isFinite(ms) ? ms : 0;
}

function live(sale: Sale, now: number): boolean {
  if (sale.voided || sale.kind === "credit" || !sale.kioskStatus) return false;
  return now - stamp(sale.createdAt) <= ORDER_WINDOW_MS;
}

/** Open tickets for the kitchen, oldest first. Collected orders are gone. */
export function kitchenQueue(sales: Sale[], now: number): Sale[] {
  return sales
    .filter((sale) => live(sale, now) && sale.kioskStatus !== "done")
    .sort((a, b) => stamp(a.createdAt) - stamp(b.createdAt));
}

/** The last few collected orders, newest first, so a mistaken "נמסר" can be undone. */
export function recentlyCollected(sales: Sale[], now: number, limit = 6): Sale[] {
  return sales
    .filter((sale) => live(sale, now) && sale.kioskStatus === "done")
    .sort((a, b) => stamp(b.prepAt ?? b.createdAt) - stamp(a.prepAt ?? a.createdAt))
    .slice(0, limit);
}

/** Numbers for the customer-facing pickup board. */
export function pickupBoard(sales: Sale[], now: number): { preparing: number[]; ready: number[] } {
  const preparing: { number: number; at: number }[] = [];
  const ready: { number: number; at: number }[] = [];
  for (const sale of sales) {
    if (!live(sale, now)) continue;
    if (sale.kioskStatus === "new" || sale.kioskStatus === "preparing") {
      preparing.push({ number: sale.number, at: stamp(sale.createdAt) });
    } else if (sale.kioskStatus === "ready") {
      const at = stamp(sale.prepAt ?? sale.createdAt);
      if (now - at <= READY_LINGER_MS) ready.push({ number: sale.number, at });
    }
  }
  preparing.sort((a, b) => a.at - b.at);
  ready.sort((a, b) => b.at - a.at);
  return {
    preparing: preparing.map((item) => item.number),
    ready: ready.map((item) => item.number),
  };
}

export function minutesWaiting(sale: Sale, now: number): number {
  return Math.max(0, Math.floor((now - stamp(sale.createdAt)) / 60_000));
}

export function lateness(minutes: number): "ok" | "late" | "very" {
  if (minutes >= VERY_LATE_MIN) return "very";
  if (minutes >= LATE_MIN) return "late";
  return "ok";
}

/** Most recent kiosk-or-register order the customer made with this phone. */
export function lastOrderFor(sales: Sale[], phone: string): Sale | null {
  const e164 = normalizeIsraeliMobile(phone);
  if (!e164) return null;
  let best: Sale | null = null;
  for (const sale of sales) {
    if (sale.voided || sale.kind === "credit" || sale.customerPhone !== e164) continue;
    if (!best || stamp(sale.createdAt) > stamp(best.createdAt)) best = sale;
  }
  return best;
}

/**
 * Rebuilds a past order as cart lines at today's prices. Lines whose product
 * left the kiosk menu, whose size is gone, or that are out of stock are
 * skipped and reported by name.
 */
export function reorderLines(
  sale: Sale,
  products: Product[],
): { lines: CartLine[]; skipped: string[] } {
  const byId = new Map(products.map((product) => [product.id, product]));
  const lines: CartLine[] = [];
  const skipped: string[] = [];
  const taken = new Map<string, number>();
  for (const old of sale.lines) {
    const product = old.productId ? byId.get(old.productId) : undefined;
    if (!product || !product.active || !product.kiosk) {
      skipped.push(old.name);
      continue;
    }
    const variantId = old.variantId ?? null;
    const line = buildConfiguredLine({
      product,
      variantId,
      picks: (old.modifiers ?? []).map((pick) => ({
        groupId: pick.groupId,
        optionId: pick.optionId,
      })),
      qty: old.qty,
      key: `k_${crypto.randomUUID()}`,
    });
    if (!line) {
      skipped.push(old.name);
      continue;
    }
    const stock = `${product.id}:${line.variantId ?? ""}`;
    const want = (taken.get(stock) ?? 0) + line.qty;
    if (!hasEnough(product, line.variantId, want)) {
      skipped.push(old.name);
      continue;
    }
    taken.set(stock, want);
    lines.push(line);
  }
  return { lines, skipped };
}
