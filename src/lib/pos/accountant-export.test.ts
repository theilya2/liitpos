import assert from "node:assert/strict";
import test from "node:test";
import { accountantFileName, buildAccountantData, buildAccountantXlsx, exportMonths, salesInMonth, zLabel } from "@/lib/pos/accountant-export.ts";
import type { BusinessSnapshot, CashMove, Sale, ZReport } from "@/lib/pos/types.ts";
import { columnName, crc32, excelDate } from "@/lib/pos/xlsx.ts";

const business: BusinessSnapshot = {
  businessName: "קפה הדר",
  ownerName: "הדר",
  taxId: "123456789",
  address: "הרצל 1",
  phone: "050-0000000",
  receiptFooter: "",
};

function sale(partial: Partial<Sale> & Pick<Sale, "id" | "number" | "createdAt" | "amountDue">): Sale {
  const vatRate = partial.vatRate ?? 18;
  const vat = Math.round(((partial.amountDue * vatRate) / (100 + vatRate)) * 100) / 100;
  return {
    lines: [],
    discountAmount: 0,
    total: partial.amountDue,
    vatRate,
    vatAmount: vat,
    net: Math.round((partial.amountDue - vat) * 100) / 100,
    method: "cash",
    kind: "sale",
    rounding: 0,
    tendered: partial.amountDue,
    change: 0,
    voided: false,
    zId: null,
    cashierName: "נועה",
    business,
    ...partial,
  };
}

const z1: ZReport = {
  id: "z1",
  number: 7,
  closedAt: "2026-11-30T20:00:00.000Z",
  closedBy: "נועה",
  storeName: "קפה הדר",
  registerNo: 1,
  from: "2026-11-01T06:00:00.000Z",
  to: "2026-11-30T20:00:00.000Z",
  salesCount: 2,
  voidCount: 1,
  turnover: 190,
  vat: 28.98,
  net: 161.02,
  byMethod: [{ method: "cash", total: 72, sales: 82, refunds: 10 }, { method: "card", total: 118 }],
  creditCount: 1,
  creditTotal: 10,
  grossTurnover: 200,
  openingFloat: 300,
  cashTaken: 72,
  cashExpected: 372,
  cashCounted: 370,
  variance: -2,
  leftInDrawer: 300,
  drawerOpens: 3,
};

const sales: Sale[] = [
  // 23:30 on Oct 31 UTC is 01:30 on Nov 1 in Israel, so it belongs to November.
  sale({ id: "s1", number: 1, createdAt: "2026-10-31T23:30:00.000Z", amountDue: 82, method: "cash", zId: "z1", channel: "kiosk" }),
  sale({
    id: "s2",
    number: 2,
    createdAt: "2026-11-15T10:00:00.000Z",
    amountDue: 118,
    method: "card",
    zId: "z1",
    promoAmount: 5,
    tenders: [{ method: "card", amount: 118, tendered: 118, change: 0, rounding: 0, payments: 3 }],
  }),
  sale({ id: "s3", number: 3, createdAt: "2026-11-15T11:00:00.000Z", amountDue: 50, voided: true, zId: "z1" }),
  sale({ id: "c1", number: 1, createdAt: "2026-11-20T09:00:00.000Z", amountDue: 10, kind: "credit", creditOfId: "s1", creditOfNumber: 1, zId: "z1" }),
  // December, and still in an open shift.
  sale({ id: "s4", number: 4, createdAt: "2026-12-02T09:00:00.000Z", amountDue: 30 }),
];

const cashMoves: CashMove[] = [
  { id: "m1", at: "2026-11-10T08:00:00.000Z", direction: "out", amount: 40, reason: "חלב", by: "נועה", employeeId: "u1", zId: "z1" },
];

test("months follow Israel time", () => {
  assert.deepEqual(
    salesInMonth(sales, "2026-11").map((item) => item.id),
    ["s1", "s2", "s3", "c1"],
  );
  assert.deepEqual(salesInMonth(sales, "2026-10"), []);
});

test("summary figures net out credits and skip voided receipts", () => {
  const data = buildAccountantData({ month: "2026-11", business, vatRate: 18, sales, zReports: [z1], cashMoves, now: new Date("2026-12-01T08:00:00Z") });
  assert.deepEqual(data.counts, { receipts: 2, credits: 1, voided: 1, zReports: 1, openShift: 0 });
  assert.equal(data.turnover, 190);
  assert.equal(data.vat, 28.98);
  assert.deepEqual(
    data.sheets.map((sheet) => sheet.name),
    ["סיכום", "לפי יום", "מסמכים", "דוחות Z", "תנועות מזומן"],
  );
});

test("documents sheet signs credits negative and blanks voided amounts", () => {
  const data = buildAccountantData({ month: "2026-11", business, vatRate: 18, sales, zReports: [z1], cashMoves });
  const docs = data.sheets[2].rows;
  const header = docs[0] as string[];
  const total = header.indexOf("סכום כולל מע״מ");
  const cancelled = header.indexOf("סכום שבוטל");
  const zCol = header.indexOf("דוח Z");
  const payments = header.indexOf("תשלומים");
  const byId = (index: number) => docs[index + 1];
  assert.deepEqual(byId(0)[total], { money: 82, bold: false });
  assert.equal(byId(1)[payments], 3);
  assert.equal(byId(2)[total], "");
  assert.deepEqual(byId(2)[cancelled], { money: 50, bold: false });
  assert.deepEqual(byId(3)[total], { money: -10, bold: false });
  assert.equal(byId(3)[zCol], "7");
  const sum = docs.slice(1).reduce((acc, row) => acc + (typeof row[total] === "object" && row[total] && "money" in row[total] ? row[total].money : 0), 0);
  assert.equal(Math.round(sum * 100) / 100, 190);
});

test("open-shift documents are flagged", () => {
  const data = buildAccountantData({ month: "2026-12", business, vatRate: 18, sales, zReports: [z1], cashMoves });
  assert.equal(data.counts.openShift, 1);
  const docs = data.sheets[2].rows;
  assert.equal(docs[1][docs[0].indexOf("דוח Z")], "פתוח");
});

test("a month with two VAT rates lists both", () => {
  const mixed = [
    sale({ id: "a", number: 10, createdAt: "2026-11-02T10:00:00.000Z", amountDue: 117, vatRate: 17 }),
    sale({ id: "b", number: 11, createdAt: "2026-11-03T10:00:00.000Z", amountDue: 118, vatRate: 18 }),
  ];
  const data = buildAccountantData({ month: "2026-11", business, vatRate: 18, sales: mixed, zReports: [], cashMoves: [] });
  const summary = data.sheets[0].rows;
  const rates = summary.filter((row) => row[0] === "17%" || row[0] === "18%");
  assert.equal(rates.length, 2);
  assert.deepEqual(rates[0][2], { money: 17, bold: false });
  assert.deepEqual(rates[1][2], { money: 18, bold: false });
});

test("the workbook is a valid zip with the expected parts", () => {
  const { bytes } = buildAccountantXlsx({ month: "2026-11", business, vatRate: 18, sales, zReports: [z1], cashMoves, now: new Date("2026-12-01T08:00:00Z") });
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const text = new TextDecoder().decode(bytes);
  for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet5.xml"]) assert.ok(text.includes(part), part);
  assert.ok(text.includes("קפה הדר"));
  assert.ok(text.includes('rightToLeft="1"'));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(bytes.length - 22 + 10, true), 10);
});

test("helpers", () => {
  assert.equal(columnName(0), "A");
  assert.equal(columnName(25), "Z");
  assert.equal(columnName(26), "AA");
  assert.equal(excelDate("2026-11-01"), 46327);
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.equal(accountantFileName("2026-11", "קפה הדר"), "קפה-הדר-liitpos-2026-11.xlsx");
  assert.deepEqual(exportMonths(sales, [z1], Date.parse("2026-12-19T10:00:00Z")), ["2026-12", "2026-11"]);
});

test("tax invoice fields show the invoice number, buyer and allocation number", () => {
  const invoiceSales = [
    sale({
      id: "t1",
      number: 50,
      createdAt: "2026-12-03T10:00:00.000Z",
      amountDue: 11800,
      zId: "zt",
      originalBy: "print",
      invoice: { type: "tax-invoice-receipt", series: 2, seq: 145, no: "2-000145", customer: { name: "חברה בע״מ", taxId: "515555555", address: "הרצל 2" }, allocationNo: "123456789" },
    }),
    sale({ id: "t2", number: 51, createdAt: "2026-12-04T10:00:00.000Z", amountDue: 20, invoice: { type: "tax-invoice-receipt", series: 2, seq: 146, no: "2-000146" } }),
    sale({
      id: "t3",
      number: 3,
      createdAt: "2026-12-05T10:00:00.000Z",
      amountDue: 20,
      kind: "credit",
      creditOfNumber: 51,
      originalBy: "digital",
      invoice: { type: "tax-credit-invoice", series: 2, seq: 4, no: "2-000004", creditOfNo: "2-000146" },
    }),
  ];
  const zt: ZReport = { ...z1, id: "zt", number: 40, closedAt: "2026-12-03T20:00:00.000Z", registerNo: 2, zSeq: 14, grandSales: 50000, grandCredits: 300, firstDocNo: "2-000140", lastDocNo: "2-000145" };
  assert.equal(zLabel(zt), "2-14");
  assert.equal(zLabel(z1), "7");
  const data = buildAccountantData({ month: "2026-12", business, vatRate: 18, sales: invoiceSales, zReports: [zt], cashMoves: [] });
  const docs = data.sheets[2].rows;
  const header = docs[0] as string[];
  const col = (name: string) => header.indexOf(name);
  assert.equal(docs[1][col("סוג מסמך")], "חשבונית מס קבלה");
  assert.equal(docs[1][col("מספר מסמך")], "2-000145");
  assert.equal(docs[1][col("מספר פנימי")], 50);
  assert.equal(docs[1][col("ח.פ. / עוסק לקוח")], "515555555");
  assert.equal(docs[1][col("מספר הקצאה")], "123456789");
  assert.equal(docs[1][col("מקור")], "הודפס");
  assert.equal(docs[1][col("דוח Z")], "2-14");
  assert.equal(docs[2][col("מקור")], "לא נמסר");
  assert.equal(docs[3][col("סוג מסמך")], "חשבונית מס זיכוי");
  assert.equal(docs[3][col("זיכוי למסמך")], "2-000146");
  const summary = data.sheets[0].rows;
  const row = (label: string) => summary.find((item) => item[0] === label);
  assert.equal(row("חשבוניות מס קבלה / קבלות")?.[2], "2-000145 עד 2-000146");
  assert.equal(row("חשבוניות ללקוח עסקי")?.[1], 1);
  assert.equal(row("מסמכים עם מספר הקצאה")?.[1], 1);
  const zRows = data.sheets[3].rows;
  const zHeader = zRows[0] as string[];
  assert.equal(zRows[1][0], "2-14");
  assert.equal(zRows[1][zHeader.indexOf("חשבוניות מס קבלה")], "2-000140 עד 2-000145");
  assert.deepEqual(zRows[1][zHeader.indexOf("מצטבר מכירות בקופה")], { money: 50000, bold: false });
});
