import assert from "node:assert/strict";
import test from "node:test";
import { answer, periodOf } from "@/lib/pos/ask.ts";
import { formatILS } from "@/lib/pos/money.ts";
import type { Product, Sale } from "@/lib/pos/types.ts";

/** Saturday 5 Dec 2026, 20:00 local. */
const NOW = new Date(2026, 11, 5, 20, 0, 0).getTime();

function at(daysAgo: number, hour: number): string {
  const date = new Date(NOW);
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

function sale(
  createdAt: string,
  productId: string,
  name: string,
  qty: number,
  amount: number,
  extra: Partial<Sale> = {},
): Sale {
  return {
    id: crypto.randomUUID(),
    number: 1,
    createdAt,
    lines: [{ productId, name, unitPrice: amount / qty, qty, lineTotal: amount }],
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

const products = [
  { id: "latte", name: "לאטה" },
  { id: "croissant", name: "קרואסון" },
] as Product[];
const sales = [
  sale(at(0, 9), "latte", "לאטה · גדול", 2, 30),
  sale(at(0, 9), "croissant", "קרואסון", 1, 12),
  sale(at(0, 14), "latte", "לאטה", 1, 14, { channel: "kiosk" }),
  sale(at(1, 10), "latte", "לאטה", 4, 56),
  sale(at(1, 11), "latte", "לאטה", 1, 14, { voided: true }),
];

test("periods: today, yesterday, a weekday, this week and the last N days", () => {
  assert.equal(periodOf("כמה היום", NOW)?.label, "היום");
  assert.equal(periodOf("אתמול", NOW)?.label, "אתמול");
  assert.equal(periodOf("שישי שעבר", NOW)?.label, "ביום שישי 4.12");
  assert.equal(periodOf("שבת שעברה", NOW)?.label, "ביום שבת 28.11");
  assert.equal(periodOf("השבוע", NOW)?.from, new Date(2026, 10, 29).getTime());
  assert.equal(periodOf("ב-30 ימים", NOW)?.label, "ב-30 הימים האחרונים");
  assert.equal(periodOf("משהו", NOW), null);
});

test("turnover today, with a comparison", () => {
  assert.equal(
    answer("כמה מכרתי היום?", sales, products, NOW),
    `היום: מחזור ${formatILS(56)} ב-3 עסקאות.`,
  );
  assert.match(answer("היום לעומת אתמול", sales, products, NOW), /ב-1 עסקאות \(0%\)/);
});

test("product questions match the product name", () => {
  assert.equal(
    answer("כמה לאטה מכרתי היום", sales, products, NOW),
    `היום נמכרו 3 × לאטה בסך ${formatILS(44)}.`,
  );
  assert.match(answer("כמה לאטה היום לעומת אתמול", sales, products, NOW), /אתמול: 4 \(-25%\)/);
});

test("top products, peak hour, counts and kiosk share", () => {
  assert.match(answer("מה הכי נמכר היום", sales, products, NOW), /1\. לאטה · 3 יח׳/);
  assert.equal(
    answer("מה שעת השיא היום", sales, products, NOW),
    "שעת השיא היום: 09:00, עם 2 עסקאות.",
  );
  assert.equal(answer("כמה עסקאות היו אתמול", sales, products, NOW), "אתמול היו 1 עסקאות.");
  assert.equal(
    answer("כמה הזמנות מהקיוסק היום", sales, products, NOW),
    "היום היו 1 הזמנות מהקיוסק מתוך 3.",
  );
  assert.equal(answer("כמה ביטולים אתמול", sales, products, NOW), "אתמול בוטלו 1 קבלות.");
});

test("an unknown question lists examples", () => {
  assert.match(answer("מה מזג האוויר", sales, products, NOW), /לא הבנתי/);
});
