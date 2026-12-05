import assert from "node:assert/strict";
import test from "node:test";
import { applyDocs, changesToDocs, preorderDoc } from "@/lib/pos/docs.ts";
import {
  buildPreOrder,
  cleanPreOrder,
  nextPreOrderNumber,
  publicMenu,
} from "@/lib/pos/preorder.ts";
import { emptyBranch, cloneSettings } from "@/lib/pos/seed.ts";
import type { PreOrder, Product } from "@/lib/pos/types.ts";

function product(id: string, extra: Partial<Product> = {}): Product {
  return {
    id,
    name: id,
    price: 12,
    cost: 4,
    supplierId: "s1",
    categoryId: "hot",
    sku: "SKU",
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

const products = [
  product("latte", {
    variants: [
      { id: "big", name: "גדול", price: 15, sku: "L", barcode: "729", stock: 0, active: true },
    ],
    modifierGroups: [
      {
        id: "milk",
        name: "חלב",
        required: true,
        min: 1,
        max: 1,
        options: [
          { id: "oat", name: "שיבולת", price: 2 },
          { id: "reg", name: "רגיל", price: 0 },
        ],
      },
    ],
  }),
  product("cookie", { trackStock: true, stock: 2 }),
  product("secret", { kiosk: false }),
];

const NOW = "2026-12-05T10:00:00.000Z";

test("a pre-order is priced from the menu, not from the phone", () => {
  const result = buildPreOrder({
    request: {
      name: "  רונית ",
      phone: "052-1234567",
      pickupAt: "10:30",
      lines: [
        {
          productId: "latte",
          variantId: "big",
          picks: [{ groupId: "milk", optionId: "oat" }],
          qty: 2,
          unitPrice: 0.01,
        } as never,
        { productId: "cookie", qty: 2 },
      ],
    },
    products,
    id: "order_abcdefgh",
    number: 7,
    now: NOW,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.order.name, "רונית");
  assert.equal(result.order.phone, "+972521234567");
  assert.equal(result.order.lines[0].unitPrice, 17);
  assert.equal(result.order.total, 58);
  assert.equal(result.order.status, "new");
});

test("a pre-order is refused for missing choices, hidden items, stock, a bad phone or a short name", () => {
  const base = { name: "דן", phone: "0521234567", lines: [{ productId: "cookie", qty: 1 }] };
  const run = (patch: object) =>
    buildPreOrder({
      request: { ...base, ...patch },
      products,
      id: "order_abcdefgh",
      number: 1,
      now: NOW,
    });
  assert.equal(run({}).ok, true);
  assert.equal(run({ lines: [{ productId: "latte", variantId: "big", qty: 1 }] }).ok, false);
  assert.equal(run({ lines: [{ productId: "secret", qty: 1 }] }).ok, false);
  assert.equal(run({ lines: [{ productId: "cookie", qty: 3 }] }).ok, false);
  assert.equal(run({ lines: [{ productId: "cookie", qty: 0 }] }).ok, false);
  assert.equal(run({ phone: "123" }).ok, false);
  assert.equal(run({ name: "א" }).ok, false);
  assert.equal(run({ lines: [] }).ok, false);
});

test("the public menu hides cost, supplier, codes and exact stock", () => {
  const menu = publicMenu({
    businessName: "קפה",
    logo: null,
    categories: [
      { id: "hot", name: "חמים" },
      { id: "empty", name: "ריק" },
    ],
    products: [...products, product("big-stock", { trackStock: true, stock: 500 })],
  });
  assert.deepEqual(menu.categories, [{ id: "hot", name: "חמים" }]);
  assert.equal(
    menu.products.some((item) => item.id === "secret"),
    false,
  );
  for (const item of menu.products) {
    assert.equal(item.cost, undefined);
    assert.equal(item.supplierId, undefined);
    assert.equal(item.sku, "");
    assert.ok(item.stock <= 20);
  }
  assert.equal(menu.products[0].variants?.[0].barcode, "");
});

test("order numbers count up through the day and wrap after 999", () => {
  assert.equal(nextPreOrderNumber([]), 1);
  assert.equal(nextPreOrderNumber([{ number: 4 }, { number: 9 }]), 10);
  assert.equal(nextPreOrderNumber([{ number: 999 }]), 1);
});

test("pre-orders sync: a newer status wins and a stale cloud copy never moves an order back", () => {
  const settings = cloneSettings();
  const branch = { ...emptyBranch("biz", settings, []), preorders: [] as PreOrder[] };
  const order = cleanPreOrder({
    id: "order_abcdefgh",
    number: 3,
    createdAt: NOW,
    name: "דן",
    phone: "0521234567",
    lines: [{ productId: "cookie", name: "cookie", unitPrice: 12, qty: 1 }],
    status: "new",
    statusAt: NOW,
  })!;
  let result = applyDocs({
    stores: [branch],
    staff: [],
    activeStoreId: "biz",
    outbox: [],
    docs: [preorderDoc("biz", order, NOW)],
  });
  assert.equal(result.stores[0].preorders?.length, 1);
  const accepted = { ...order, status: "accepted" as const, statusAt: "2026-12-05T10:05:00.000Z" };
  const pushed = changesToDocs(
    {
      sales: [],
      stockMoves: [],
      zReports: [],
      drawerOpens: [],
      preorders: result.stores[0].preorders,
    },
    { ...result.stores[0], preorders: [accepted] },
    { preorders: [accepted] },
  );
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].kind, "preorder");
  result = applyDocs({
    stores: [{ ...result.stores[0], preorders: [accepted] }],
    staff: [],
    activeStoreId: "biz",
    outbox: [],
    docs: [preorderDoc("biz", order, NOW)],
  });
  assert.equal(result.stores[0].preorders?.[0].status, "accepted");
});
