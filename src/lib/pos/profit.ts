import { roundMoney } from "@/lib/pos/money";
import type { Product, Promo, Sale } from "@/lib/pos/types";

const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_TARGET_MARGIN = 30;

export type MarginRow = {
  productId: string;
  name: string;
  qty: number;
  /** Revenue before VAT. */
  revenue: number;
  /** Cost before VAT for the units sold. */
  cost: number;
  profit: number;
  /** Profit as a percent of revenue before VAT. */
  margin: number;
};

function stamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Profit per product over the last `days`. Prices include VAT and the cost
 * on the product card is taken as before VAT, the way supplier invoices
 * show it. Products without a cost are left out and listed separately.
 */
export function marginRows(
  sales: Sale[],
  products: Product[],
  now: number,
  days: number,
): { rows: MarginRow[]; missingCost: { productId: string; name: string; revenue: number }[] } {
  const from = now - days * DAY_MS;
  const byId = new Map(products.map((product) => [product.id, product]));
  const acc = new Map<string, { qty: number; revenue: number }>();
  for (const sale of sales) {
    if (sale.voided || stamp(sale.createdAt) < from) continue;
    const sign = sale.kind === "credit" ? -1 : 1;
    const gross = sale.lines.reduce((sum, line) => sum + line.lineTotal, 0);
    // Spread receipt-level discounts and promotions over the lines.
    const factor = gross > 0 ? sale.amountDue / gross : 1;
    const vat = 1 + (sale.vatRate ?? 18) / 100;
    for (const line of sale.lines) {
      if (!line.productId) continue;
      const row = acc.get(line.productId) ?? { qty: 0, revenue: 0 };
      row.qty += sign * line.qty;
      row.revenue += (sign * line.lineTotal * factor) / vat;
      acc.set(line.productId, row);
    }
  }
  const rows: MarginRow[] = [];
  const missingCost: { productId: string; name: string; revenue: number }[] = [];
  for (const [productId, row] of acc) {
    const product = byId.get(productId);
    if (!product || row.qty <= 0) continue;
    const revenue = roundMoney(row.revenue);
    if (!(typeof product.cost === "number" && product.cost > 0)) {
      missingCost.push({ productId, name: product.name, revenue });
      continue;
    }
    const cost = roundMoney(product.cost * row.qty);
    const profit = roundMoney(revenue - cost);
    rows.push({
      productId,
      name: product.name,
      qty: roundMoney(row.qty),
      revenue,
      cost,
      profit,
      margin: revenue > 0 ? Math.round((profit / revenue) * 100) : 0,
    });
  }
  rows.sort((a, b) => b.profit - a.profit);
  missingCost.sort((a, b) => b.revenue - a.revenue);
  return { rows, missingCost };
}

/** Margin on the price card alone, before anything is sold. */
export function listMargin(product: Product, vatRate: number): number | null {
  if (!(typeof product.cost === "number" && product.cost > 0) || product.price <= 0) return null;
  const net = product.price / (1 + vatRate / 100);
  return Math.round(((net - product.cost) / net) * 100);
}

/** Price that reaches the target margin, VAT included, rounded up to the next 0.90. */
export function priceForMargin(cost: number, target: number, vatRate: number): number {
  const net = cost / (1 - Math.min(95, Math.max(0, target)) / 100);
  const gross = net * (1 + vatRate / 100);
  const whole = Math.floor(gross);
  const candidate = whole + 0.9;
  return roundMoney(candidate >= gross ? candidate : whole + 1.9);
}

export type SlowRow = {
  productId: string;
  name: string;
  stock: number;
  /** Money tied up in stock, at cost. Zero when the cost is unknown. */
  tiedUp: number;
  lastSold: string | null;
};

/** Active products that did not sell in `days`, the ones holding the most money first. */
export function slowMovers(
  sales: Sale[],
  products: Product[],
  now: number,
  days: number,
): SlowRow[] {
  const from = now - days * DAY_MS;
  const last = new Map<string, number>();
  for (const sale of sales) {
    if (sale.voided || sale.kind === "credit") continue;
    const at = stamp(sale.createdAt);
    for (const line of sale.lines) {
      if (!line.productId) continue;
      if (at > (last.get(line.productId) ?? 0)) last.set(line.productId, at);
    }
  }
  return products
    .filter((product) => product.active && (last.get(product.id) ?? 0) < from)
    .map((product) => {
      const stock = product.trackStock ? Math.max(0, product.stock) : 0;
      const seen = last.get(product.id);
      return {
        productId: product.id,
        name: product.name,
        stock,
        tiedUp: roundMoney(stock * (product.cost ?? 0)),
        lastSold: seen ? new Date(seen).toISOString() : null,
      };
    })
    .sort((a, b) => b.tiedUp - a.tiedUp || a.name.localeCompare(b.name, "he"));
}

/** A time-limited percent deal on one product, ready for the promotions list. */
export function happyHourPromo(input: {
  product: Product;
  percent: number;
  startTime: string;
  endTime: string;
  days?: number[];
}): Promo {
  return {
    id: `promo_hh_${crypto.randomUUID().slice(0, 8)}`,
    name: `שעה שמחה · ${input.product.name}`.slice(0, 40),
    active: true,
    kind: "percent",
    stackable: false,
    productId: input.product.id,
    categoryId: "",
    rewardProductId: "",
    buyQty: 1,
    getQty: 1,
    bundlePrice: 0,
    percent: Math.min(90, Math.max(1, Math.round(input.percent))),
    amount: 0,
    rewardPercent: 100,
    productIds: [],
    minSpend: 0,
    days: input.days ?? [],
    startTime: input.startTime,
    endTime: input.endTime,
    startDate: "",
    endDate: "",
  };
}
