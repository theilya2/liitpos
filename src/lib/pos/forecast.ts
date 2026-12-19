import { roundMoney } from "@/lib/pos/money";
import type { Product, Sale, Supplier } from "@/lib/pos/types";

const DAY_MS = 24 * 60 * 60 * 1000;

function stamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function dayStart(value: number): number {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Same calendar day `n` days earlier, at local midnight. Survives the DST switch. */
function daysBefore(start: number, n: number): number {
  const date = new Date(start);
  date.setDate(date.getDate() - n);
  return date.getTime();
}

export type DayForecast = {
  /** How many past same weekdays had sales and were averaged. */
  basedOn: number;
  turnover: number;
  orders: number;
  /** Expected turnover per hour of the day, only hours that ever had sales. */
  hours: { hour: number; turnover: number }[];
  /** Units to expect per product, most first. */
  items: { productId: string; name: string; qty: number }[];
  /** Change of the last two weeks against the two before, when there is data. */
  trend: number | null;
};

/**
 * Expected sales for `day`, averaged from the same weekday over the last
 * `weeks` weeks. Weeks with no sales at all (closed, holiday) are skipped.
 */
export function forecastDay(sales: Sale[], day: number, weeks = 4): DayForecast {
  const target = dayStart(day);
  const buckets: Sale[][] = [];
  for (let week = 1; week <= weeks; week += 1) {
    const from = daysBefore(target, week * 7);
    const to = daysBefore(target, week * 7 - 1);
    buckets.push(
      sales.filter(
        (sale) =>
          !sale.voided &&
          sale.kind !== "credit" &&
          stamp(sale.createdAt) >= from &&
          stamp(sale.createdAt) < to,
      ),
    );
  }
  const open = buckets.filter((bucket) => bucket.length > 0);
  const n = open.length;
  const hours = new Map<number, number>();
  const items = new Map<string, { name: string; qty: number }>();
  let turnover = 0;
  let orders = 0;
  for (const bucket of open) {
    for (const sale of bucket) {
      turnover += sale.amountDue;
      orders += 1;
      const hour = new Date(sale.createdAt).getHours();
      hours.set(hour, (hours.get(hour) ?? 0) + sale.amountDue);
      for (const line of sale.lines) {
        if (!line.productId) continue;
        const row = items.get(line.productId) ?? { name: line.name.split(" · ")[0], qty: 0 };
        row.qty += line.qty;
        items.set(line.productId, row);
      }
    }
  }
  const sum = (bucket: Sale[]) => bucket.reduce((total, sale) => total + sale.amountDue, 0);
  const recent = buckets.slice(0, 2).filter((bucket) => bucket.length);
  const older = buckets.slice(2, 4).filter((bucket) => bucket.length);
  const recentAvg = recent.length
    ? recent.reduce((total, bucket) => total + sum(bucket), 0) / recent.length
    : 0;
  const olderAvg = older.length
    ? older.reduce((total, bucket) => total + sum(bucket), 0) / older.length
    : 0;
  return {
    basedOn: n,
    turnover: n ? roundMoney(turnover / n) : 0,
    orders: n ? Math.round(orders / n) : 0,
    hours: [...hours.entries()]
      .sort(([a], [b]) => a - b)
      .map(([hour, total]) => ({ hour, turnover: roundMoney(total / n) })),
    items: [...items.entries()]
      .map(([productId, row]) => ({
        productId,
        name: row.name,
        qty: Math.round((row.qty / n) * 10) / 10,
      }))
      .filter((row) => row.qty >= 0.5)
      .sort((a, b) => b.qty - a.qty),
    trend:
      recent.length && older.length && olderAvg > 0
        ? Math.round(((recentAvg - olderAvg) / olderAvg) * 100)
        : null,
  };
}

export type ReorderRow = {
  productId: string;
  variantId: string | null;
  name: string;
  stock: number;
  perDay: number;
  /** Days of stock left at the current pace. Null when it does not sell. */
  daysLeft: number | null;
  order: number;
  supplierId: string;
};

/**
 * What to order so stock lasts `coverDays` and stays above the low-stock
 * mark, from the average daily sales over the last `lookbackDays`.
 */
export function reorderSuggestions(
  products: Product[],
  sales: Sale[],
  now: number,
  coverDays = 7,
  lookbackDays = 28,
): ReorderRow[] {
  const from = now - lookbackDays * DAY_MS;
  const sold = new Map<string, number>();
  for (const sale of sales) {
    if (sale.voided || stamp(sale.createdAt) < from) continue;
    const sign = sale.kind === "credit" ? -1 : 1;
    for (const line of sale.lines) {
      if (!line.productId) continue;
      const key = `${line.productId}|${line.variantId ?? ""}`;
      sold.set(key, (sold.get(key) ?? 0) + sign * line.qty);
    }
  }
  const rows: ReorderRow[] = [];
  for (const product of products) {
    if (!product.active || !product.trackStock) continue;
    const versions = (product.variants ?? []).filter((variant) => variant.active !== false);
    const units = versions.length
      ? versions.map((variant) => ({
          variantId: variant.id,
          name: `${product.name} · ${variant.name}`,
          stock: variant.stock,
        }))
      : [{ variantId: null, name: product.name, stock: product.stock }];
    for (const unit of units) {
      const perDay = Math.max(
        0,
        (sold.get(`${product.id}|${unit.variantId ?? ""}`) ?? 0) / lookbackDays,
      );
      const stock = Math.max(0, unit.stock);
      const need = Math.ceil(perDay * coverDays + product.lowStock - stock);
      const low = stock <= product.lowStock;
      if (need <= 0 && !low) continue;
      const order = Math.max(
        need,
        low && perDay === 0 ? Math.max(1, product.lowStock - stock + 1) : 0,
      );
      if (order <= 0) continue;
      rows.push({
        productId: product.id,
        variantId: unit.variantId,
        name: unit.name,
        stock,
        perDay: Math.round(perDay * 10) / 10,
        daysLeft: perDay > 0 ? Math.floor(stock / perDay) : null,
        order,
        supplierId: product.supplierId ?? "",
      });
    }
  }
  return rows.sort(
    (a, b) =>
      (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || a.name.localeCompare(b.name, "he"),
  );
}

export function groupBySupplier(
  rows: ReorderRow[],
  suppliers: Supplier[],
): { supplierId: string; name: string; rows: ReorderRow[] }[] {
  const names = new Map(suppliers.map((supplier) => [supplier.id, supplier.name]));
  const groups = new Map<string, ReorderRow[]>();
  for (const row of rows) {
    const key = names.has(row.supplierId) ? row.supplierId : "";
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([supplierId, list]) => ({
      supplierId,
      name: names.get(supplierId) ?? "ללא ספק",
      rows: list,
    }))
    .sort(
      (a, b) =>
        (a.supplierId ? 0 : 1) - (b.supplierId ? 0 : 1) || a.name.localeCompare(b.name, "he"),
    );
}

export function supplierOrderText(
  businessName: string,
  supplierName: string,
  rows: { name: string; order: number }[],
): string {
  const lines = [
    `שלום${supplierName && supplierName !== "ללא ספק" ? ` ${supplierName}` : ""},`,
    `הזמנה מ${businessName || "העסק"}:`,
    "",
  ];
  for (const row of rows) lines.push(`• ${row.name} × ${row.order}`);
  lines.push("", "תודה!");
  return lines.join("\n");
}
