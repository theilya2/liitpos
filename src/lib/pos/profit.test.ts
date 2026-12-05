import assert from "node:assert/strict";
import test from "node:test";
import { cleanPromos, priceCart } from "@/lib/pos/promo.ts";
import {
  happyHourPromo,
  listMargin,
  marginRows,
  priceForMargin,
  slowMovers,
} from "@/lib/pos/profit.ts";
import type { Product, Sale } from "@/lib/pos/types.ts";

const NOW = new Date(2026, 11, 5, 20, 0, 0).getTime();
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

function product(
  id: string,
  price: number,
  cost: number | undefined,
  extra: Partial<Product> = {},
): Product {
  return {
    id,
    name: id,
    price,
    cost,
    categoryId: "c",
    sku: id,
    favorite: false,
    active: true,
    image: null,
    trackStock: false,
    stock: 0,
    lowStock: 0,
    shelf: "off",
    kiosk: true,
    extras: [],
    ...extra,
  };
}

function sale(
  createdAt: string,
  lines: { productId: string | null; qty: number; lineTotal: number }[],
  extra: Partial<Sale> = {},
): Sale {
  const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  return {
    id: crypto.randomUUID(),
    number: 1,
    createdAt,
    lines: lines.map((line) => ({
      ...line,
      name: line.productId ?? "x",
      unitPrice: line.lineTotal / line.qty,
    })),
    discountAmount: 0,
    total,
    vatRate: 18,
    vatAmount: 0,
    net: 0,
    method: "cash",
    amountDue: total,
    rounding: 0,
    tendered: total,
    change: 0,
    voided: false,
    zId: null,
    cashierName: "",
    business: {
      businessName: "",
      ownerName: "",
      taxId: "",
      address: "",
      phone: "",
      receiptFooter: "",
    },
    ...extra,
  };
}

test("margins are figured before VAT, spread receipt discounts and net out credits", () => {
  const products = [
    product("latte", 11.8, 4),
    product("cake", 23.6, 18),
    product("water", 5.9, undefined),
  ];
  const sales = [
    sale(ago(1), [{ productId: "latte", qty: 2, lineTotal: 23.6 }]),
    sale(ago(1), [{ productId: "latte", qty: 2, lineTotal: 23.6 }], { amountDue: 11.8 }),
    sale(ago(2), [{ productId: "latte", qty: 1, lineTotal: 11.8 }], { kind: "credit" }),
    sale(ago(2), [{ productId: "cake", qty: 1, lineTotal: 23.6 }]),
    sale(ago(3), [{ productId: "water", qty: 3, lineTotal: 17.7 }]),
    sale(ago(3), [{ productId: "cake", qty: 5, lineTotal: 118 }], { voided: true }),
    sale(ago(40), [{ productId: "cake", qty: 9, lineTotal: 212.4 }]),
  ];
  const { rows, missingCost } = marginRows(sales, products, NOW, 30);
  const latte = rows.find((row) => row.productId === "latte");
  assert.deepEqual(
    latte && [latte.qty, latte.revenue, latte.cost, latte.profit, latte.margin],
    [3, 20, 12, 8, 40],
  );
  const cake = rows.find((row) => row.productId === "cake");
  assert.deepEqual(cake && [cake.revenue, cake.profit, cake.margin], [20, 2, 10]);
  assert.deepEqual(missingCost, [{ productId: "water", name: "water", revenue: 15 }]);
});

test("list margin and the price that reaches a target", () => {
  assert.equal(listMargin(product("a", 11.8, 4), 18), 60);
  assert.equal(listMargin(product("a", 11.8, undefined), 18), null);
  const price = priceForMargin(18, 30, 18);
  assert.ok(price >= (18 / 0.7) * 1.18);
  assert.equal(Math.round((price % 1) * 100), 90);
});

test("slow movers are active products with no recent sale, the most money tied up first", () => {
  const products = [
    product("fresh", 10, 3),
    product("dusty", 10, 6, { trackStock: true, stock: 20 }),
    product("old", 10, 2, { trackStock: true, stock: 5 }),
    product("hidden", 10, 2, { active: false }),
  ];
  const sales = [
    sale(ago(2), [{ productId: "fresh", qty: 1, lineTotal: 10 }]),
    sale(ago(30), [{ productId: "old", qty: 1, lineTotal: 10 }]),
  ];
  const rows = slowMovers(sales, products, NOW, 14);
  assert.deepEqual(
    rows.map((row) => [row.productId, row.tiedUp, row.lastSold !== null]),
    [
      ["dusty", 120, false],
      ["old", 10, true],
    ],
  );
});

test("a happy-hour deal survives cleaning and discounts the product", () => {
  const latte = product("latte", 10, 3);
  const [promo] = cleanPromos([
    happyHourPromo({ product: latte, percent: 20, startTime: "00:00", endTime: "23:59" }),
  ]);
  assert.equal(promo.kind, "percent");
  assert.equal(promo.productId, "latte");
  const totals = priceCart(
    [{ key: "k", productId: "latte", name: "latte", unitPrice: 10, qty: 2 }],
    [latte],
    [promo],
    null,
    18,
  );
  assert.equal(totals.promoAmount, 4);
});
