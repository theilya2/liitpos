import assert from "node:assert/strict";
import test from "node:test";
import {
  forecastDay,
  groupBySupplier,
  reorderSuggestions,
  supplierOrderText,
} from "@/lib/pos/forecast.ts";
import type { Product, Sale } from "@/lib/pos/types.ts";

const NOW = new Date(2026, 11, 5, 8, 0, 0).getTime();

function at(daysAgo: number, hour: number): string {
  const date = new Date(NOW);
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

function sale(
  createdAt: string,
  productId: string,
  qty: number,
  amount: number,
  extra: Partial<Sale> = {},
): Sale {
  return {
    id: crypto.randomUUID(),
    number: 1,
    createdAt,
    lines: [{ productId, name: productId, unitPrice: amount / qty, qty, lineTotal: amount }],
    discountAmount: 0,
    total: amount,
    vatRate: 18,
    vatAmount: 0,
    net: 0,
    method: "cash",
    amountDue: amount,
    rounding: 0,
    tendered: amount,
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

function product(id: string, extra: Partial<Product> = {}): Product {
  return {
    id,
    name: id,
    price: 10,
    categoryId: "c",
    sku: id,
    favorite: false,
    active: true,
    image: null,
    trackStock: true,
    stock: 0,
    lowStock: 0,
    shelf: "off",
    kiosk: true,
    extras: [],
    ...extra,
  };
}

test("the forecast averages the same weekday and skips closed weeks", () => {
  const sales = [
    sale(at(7, 9), "latte", 4, 40),
    sale(at(7, 13), "latte", 2, 20),
    sale(at(14, 9), "latte", 2, 20),
    sale(at(21, 9), "croissant", 1, 10),
    sale(at(6, 9), "latte", 50, 500),
    sale(at(7, 10), "latte", 9, 90, { voided: true }),
  ];
  const forecast = forecastDay(sales, NOW, 4);
  assert.equal(forecast.basedOn, 3);
  assert.equal(forecast.turnover, 30);
  assert.equal(forecast.orders, 1);
  assert.deepEqual(forecast.items, [{ productId: "latte", name: "latte", qty: 2.7 }]);
  assert.deepEqual(forecast.hours, [
    { hour: 9, turnover: 23.33 },
    { hour: 13, turnover: 6.67 },
  ]);
});

test("no history means an empty forecast, not a crash", () => {
  const forecast = forecastDay([], NOW);
  assert.equal(forecast.basedOn, 0);
  assert.equal(forecast.turnover, 0);
  assert.equal(forecast.trend, null);
});

test("reorder covers a week of sales plus the low-stock mark", () => {
  const products = [
    product("milk", { stock: 5, lowStock: 3, supplierId: "tnuva" }),
    product("cola", { stock: 100, lowStock: 10 }),
    product("gum", { stock: 1, lowStock: 2 }),
    product("cup", { trackStock: false }),
    product("tee", {
      variants: [{ id: "s", name: "S", price: 10, sku: "", barcode: "", stock: 0, active: true }],
    }),
  ];
  const sales = [
    sale(at(3, 9), "milk", 56, 56),
    sale(at(2, 9), "cola", 28, 28),
    sale(at(2, 9), "cup", 99, 99),
  ];
  const rows = reorderSuggestions(products, sales, NOW, 7, 28);
  assert.deepEqual(
    rows.map((row) => [row.name, row.order, row.daysLeft]),
    [
      ["milk", 12, 2],
      ["gum", 2, null],
      ["tee · S", 1, null],
    ],
  );
  const groups = groupBySupplier(rows, [{ id: "tnuva", name: "תנובה" }]);
  assert.deepEqual(
    groups.map((group) => [group.name, group.rows.length]),
    [
      ["תנובה", 1],
      ["ללא ספק", 2],
    ],
  );
  assert.match(
    supplierOrderText("קפה ים", "תנובה", groups[0].rows),
    /שלום תנובה,\nהזמנה מקפה ים:\n\n• milk × 12/,
  );
});
