import assert from "node:assert/strict";
import test from "node:test";
import {
  kitchenQueue,
  lastOrderFor,
  lateness,
  nextPrep,
  pickupBoard,
  prevPrep,
  READY_LINGER_MS,
  recentlyCollected,
  reorderLines,
} from "@/lib/pos/orders.ts";
import type { PrepStatus, Product, Sale } from "@/lib/pos/types.ts";

const NOW = Date.parse("2026-12-05T12:00:00.000Z");

function ago(minutes: number): string {
  return new Date(NOW - minutes * 60_000).toISOString();
}

function sale(
  number: number,
  status: PrepStatus | null,
  minutes: number,
  extra: Partial<Sale> = {},
): Sale {
  return {
    id: `s${number}`,
    number,
    createdAt: ago(minutes),
    lines: [],
    discountAmount: 0,
    total: 10,
    vatRate: 18,
    vatAmount: 1.53,
    net: 8.47,
    method: "cash",
    amountDue: 10,
    rounding: 0,
    tendered: 10,
    change: 0,
    voided: false,
    zId: null,
    cashierName: "קיוסק",
    business: {
      businessName: "",
      ownerName: "",
      taxId: "",
      address: "",
      phone: "",
      receiptFooter: "",
    },
    channel: "kiosk",
    kioskStatus: status,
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
    trackStock: false,
    stock: 0,
    lowStock: 0,
    shelf: "off",
    kiosk: true,
    extras: [],
    ...extra,
  };
}

test("tickets move forward and back one step at a time", () => {
  assert.equal(nextPrep("new"), "preparing");
  assert.equal(nextPrep("preparing"), "ready");
  assert.equal(nextPrep("ready"), "done");
  assert.equal(nextPrep("done"), null);
  assert.equal(prevPrep("new"), null);
  assert.equal(prevPrep("done"), "ready");
});

test("the kitchen sees open orders oldest first, without voided, collected or stale ones", () => {
  const sales = [
    sale(5, "new", 1),
    sale(4, "preparing", 6),
    sale(3, "done", 7),
    sale(2, "new", 3, { voided: true }),
    sale(1, "new", 60 * 7),
    sale(6, null, 2, { channel: "register" }),
  ];
  assert.deepEqual(
    kitchenQueue(sales, NOW).map((item) => item.number),
    [4, 5],
  );
  assert.deepEqual(
    recentlyCollected(sales, NOW).map((item) => item.number),
    [3],
  );
});

test("the pickup board splits preparing from ready and drops old ready orders", () => {
  const sales = [
    sale(10, "new", 2),
    sale(11, "preparing", 5),
    sale(12, "ready", 4, { prepAt: ago(1) }),
    sale(13, "ready", 30, { prepAt: new Date(NOW - READY_LINGER_MS - 60_000).toISOString() }),
    sale(14, "done", 3),
  ];
  assert.deepEqual(pickupBoard(sales, NOW), { preparing: [11, 10], ready: [12] });
});

test("waiting time turns late and very late", () => {
  assert.equal(lateness(2), "ok");
  assert.equal(lateness(8), "late");
  assert.equal(lateness(20), "very");
});

test("a returning customer is found by phone in any common format", () => {
  const sales = [
    sale(1, "done", 300, { customerPhone: "+972521234567" }),
    sale(2, "done", 100, { customerPhone: "+972521234567" }),
    sale(3, "done", 50, { customerPhone: "+972521234567", voided: true }),
    sale(4, "done", 10, { customerPhone: "+972541111111" }),
  ];
  assert.equal(lastOrderFor(sales, "052-1234567")?.number, 2);
  assert.equal(lastOrderFor(sales, "+972 52 123 4567")?.number, 2);
  assert.equal(lastOrderFor(sales, "0501234567"), null);
  assert.equal(lastOrderFor(sales, "123"), null);
});

test("order again uses today's prices and skips what is no longer on the menu", () => {
  const products = [
    product("latte", {
      price: 14,
      variants: [
        { id: "big", name: "גדול", price: 16, sku: "L-B", barcode: "", stock: 0, active: true },
      ],
      modifierGroups: [
        {
          id: "milk",
          name: "חלב",
          required: false,
          min: 0,
          max: 1,
          options: [{ id: "oat", name: "שיבולת", price: 2 }],
        },
      ],
    }),
    product("borek", { kiosk: false }),
    product("cola", { trackStock: true, stock: 1 }),
  ];
  const past = sale(7, "done", 60, {
    lines: [
      {
        productId: "latte",
        variantId: "big",
        name: "לאטה · גדול · שיבולת",
        unitPrice: 15,
        qty: 2,
        lineTotal: 30,
        modifiers: [{ groupId: "milk", optionId: "oat", name: "שיבולת", price: 1 }],
      },
      { productId: "borek", name: "בורקס", unitPrice: 9, qty: 1, lineTotal: 9 },
      { productId: "cola", name: "קולה", unitPrice: 8, qty: 3, lineTotal: 24 },
      { productId: null, name: "פריט כללי", unitPrice: 5, qty: 1, lineTotal: 5 },
      { productId: "gone", name: "מוצר שנמחק", unitPrice: 5, qty: 1, lineTotal: 5 },
    ],
  });
  const result = reorderLines(past, products);
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].unitPrice, 18);
  assert.equal(result.lines[0].qty, 2);
  assert.equal(result.lines[0].variantId, "big");
  assert.deepEqual(result.skipped, ["בורקס", "קולה", "פריט כללי", "מוצר שנמחק"]);
});
