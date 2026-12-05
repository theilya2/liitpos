import assert from "node:assert/strict";
import test from "node:test";
import {
  compareBranches,
  daySummary,
  findAnomalies,
  summaryText,
  whatsappHref,
} from "@/lib/pos/insights.ts";
import type { Branch, Sale, ZReport } from "@/lib/pos/types.ts";

/** Saturday 5 Dec 2026, 20:00 local. */
const NOW = new Date(2026, 11, 5, 20, 0, 0).getTime();

function at(daysAgo: number, hour: number, minute = 0): string {
  const date = new Date(NOW);
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

let seq = 0;
function sale(createdAt: string, amount: number, extra: Partial<Sale> = {}): Sale {
  seq += 1;
  return {
    id: `s${seq}`,
    number: seq,
    createdAt,
    lines: [
      { productId: "latte", name: "לאטה · גדול", unitPrice: amount, qty: 1, lineTotal: amount },
    ],
    discountAmount: 0,
    total: amount,
    vatRate: 18,
    vatAmount: 0,
    net: amount,
    method: "cash",
    amountDue: amount,
    rounding: 0,
    tendered: amount,
    change: 0,
    voided: false,
    zId: null,
    cashierName: "דנה",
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

test("the day summary counts sales, nets out credits and compares with the same day last week", () => {
  const sales = [
    sale(at(0, 9), 20),
    sale(at(0, 9, 30), 30),
    sale(at(0, 13), 50, { channel: "kiosk", discountAmount: 5 }),
    sale(at(0, 14), 10, { kind: "credit" }),
    sale(at(0, 15), 99, { voided: true }),
    sale(at(7, 10), 50),
    sale(at(1, 10), 500),
  ];
  const summary = daySummary(sales, NOW);
  assert.equal(summary.turnover, 90);
  assert.equal(summary.count, 3);
  assert.equal(summary.average, 33.33);
  assert.equal(summary.credits, 1);
  assert.equal(summary.voids, 1);
  assert.equal(summary.kioskCount, 1);
  assert.equal(summary.discounts, 5);
  assert.equal(summary.lastWeek, 50);
  assert.equal(summary.vsLastWeek, 80);
  assert.equal(summary.top[0].name, "לאטה");
  assert.equal(summary.top[0].qty, 3);
});

test("the WhatsApp text names the weekday and the change", () => {
  const text = summaryText(daySummary([sale(at(0, 9), 120), sale(at(7, 9), 100)], NOW), "קפה ים");
  assert.match(text, /קפה ים · סיכום יום שבת 5\.12/);
  assert.match(text, /\+20%/);
  assert.ok(whatsappHref(text, "052-1234567").startsWith("https://wa.me/972521234567?text="));
  assert.ok(whatsappHref("x").startsWith("https://wa.me/?text="));
});

test("anomalies flag cash gaps, heavy voids, big discounts, refunds and no-sale drawer opens", () => {
  const sales = [
    ...Array.from({ length: 10 }, (_, index) =>
      sale(at(1, 10, index), 20, { cashierName: "יוסי" }),
    ),
    ...Array.from({ length: 3 }, (_, index) =>
      sale(at(1, 11, index), 20, { cashierName: "יוסי", voided: true }),
    ),
    sale(at(2, 12), 60, { cashierName: "דנה", discountAmount: 40, total: 60 }),
    sale(at(2, 13), 250, { cashierName: "דנה", kind: "credit" }),
    sale(at(30, 12), 60, { cashierName: "ישן", voided: true }),
  ];
  const z = {
    id: "z1",
    number: 4,
    closedAt: at(1, 22),
    closedBy: "יוסי",
    variance: -35,
  } as ZReport;
  const drawerOpens = [
    { id: "d1", at: at(1, 10, 0), by: "יוסי" },
    { id: "d2", at: at(1, 16), by: "דנה" },
    { id: "d3", at: at(1, 17), by: "דנה" },
    { id: "d4", at: at(1, 18), by: "דנה" },
  ];
  const ids = findAnomalies({ sales, drawerOpens, zReports: [z], now: NOW }).map((item) => item.id);
  assert.deepEqual(
    ids.sort(),
    ["credit-דנה", "disc-דנה", "drawer-דנה", "void-יוסי", "z-z1"].sort(),
  );
});

test("a quiet week has nothing to flag", () => {
  const sales = Array.from({ length: 20 }, (_, index) => sale(at(index % 6, 10), 25));
  assert.deepEqual(findAnomalies({ sales, drawerOpens: [], zReports: [], now: NOW }), []);
});

test("branches are ranked by turnover with the change against the period before", () => {
  const branch = (id: string, name: string, sales: Sale[]) =>
    ({ id, settings: { businessName: name }, sales }) as unknown as Branch;
  const rows = compareBranches(
    [
      branch("a", "תל אביב", [sale(at(1, 10), 100), sale(at(10, 10), 200)]),
      branch("b", "חיפה", [sale(at(2, 10), 300), sale(at(9, 10), 150)]),
    ],
    NOW,
    7,
  );
  assert.deepEqual(
    rows.map((row) => [row.name, row.turnover, row.change]),
    [
      ["חיפה", 300, 100],
      ["תל אביב", 100, -50],
    ],
  );
});

test("the business WhatsApp number is stored as digits with the country code", async () => {
  const { whatsappDigits, normalizeKioskSettings } = await import("@/lib/pos/kiosk.ts");
  assert.equal(whatsappDigits("050-123 4567"), "972501234567");
  assert.equal(whatsappDigits("+972 50 123 4567"), "972501234567");
  assert.equal(whatsappDigits("00972-3-1234567"), "97231234567");
  assert.equal(whatsappDigits("123"), "");
  assert.equal(
    normalizeKioskSettings({ ownerWhatsapp: "0501234567" }).ownerWhatsapp,
    "972501234567",
  );
  assert.ok(whatsappHref("x", "972501234567").startsWith("https://wa.me/972501234567?"));
});
