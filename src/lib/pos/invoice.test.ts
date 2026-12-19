import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALLOCATION_THRESHOLD,
  copyMark,
  floorFromDocs,
  formatDocNo,
  mergeSeries,
  needsAllocation,
  readSeriesFloor,
  validIsraeliId,
  type SeriesFloor,
} from "./invoice.ts";
import { receiptPrintLines } from "./printer.ts";
import { invoiceBlocker, usePos } from "./store.ts";

function pairedRegister(registerNo: number) {
  const businessId = usePos.getState().activeStoreId;
  usePos.setState({
    sessionUserId: "u-manager",
    cart: [],
    discount: null,
    sales: [],
    zReports: [],
    outbox: [],
    lastGoodSync: null,
    appliedReleaseAt: null,
    drawerOpens: [],
    cashMoves: [],
    stockMoves: [],
    registerNo,
    registerName: "דלפק",
    registerBusinessId: businessId,
    registerRevoked: false,
    invoiceSeries: null,
    invoiceCustomer: null,
    invoiceAllocation: "",
    seriesUnsupported: false,
  });
  return businessId;
}

function floor(businessId: string, registerNo: number, patch: Partial<SeriesFloor> = {}): SeriesFloor {
  return { businessId, registerNo, tax: 0, credit: 0, z: 0, grandSales: 0, grandCredits: 0, ...patch };
}

function sellOne(qty = 1) {
  assert.equal(usePos.getState().addCartLine({ key: "", productId: null, name: "מוצר בדיקה", unitPrice: 12.5, qty }), true);
  return usePos.getState().checkout({ method: "card", tendered: 0, payments: 1 });
}

describe("tax invoice numbering", () => {
  it("issues nothing until the cloud confirms where a newly paired register's series continues", () => {
    const businessId = pairedRegister(2);
    assert.ok(invoiceBlocker(usePos.getState()));
    assert.equal(sellOne(), null);
    usePos.getState().adoptSeries(floor(businessId, 2, { tax: 144, credit: 2, z: 9, grandSales: 1000, grandCredits: 50 }));
    assert.equal(invoiceBlocker(usePos.getState()), null);
    const first = sellOne(2);
    assert.ok(first?.invoice);
    assert.equal(first.invoice.type, "tax-invoice-receipt");
    assert.equal(first.invoice.no, "2-000145");
    const second = sellOne();
    assert.equal(second?.invoice?.no, "2-000146");
  });

  it("continues the series after a reinstall and never moves a counter back", () => {
    const businessId = pairedRegister(2);
    usePos.getState().adoptSeries(floor(businessId, 2, { tax: 146 }));
    assert.equal(sellOne()?.invoice?.no, "2-000147");
    // A stale or lower answer from the cloud does not lower the counter.
    usePos.getState().adoptSeries(floor(businessId, 2, { tax: 10 }));
    assert.equal(sellOne()?.invoice?.no, "2-000148");
    // Reinstall: local memory is gone, the cloud remembers 148.
    pairedRegister(2);
    assert.equal(sellOne(), null);
    usePos.getState().adoptSeries(floor(businessId, 2, { tax: 148 }));
    assert.equal(sellOne()?.invoice?.no, "2-000149");
  });

  it("gives a second register its own series so offline registers never collide", () => {
    const businessId = pairedRegister(3);
    usePos.getState().adoptSeries(floor(businessId, 3));
    assert.equal(sellOne()?.invoice?.no, "3-000001");
    // A floor for another register is ignored.
    usePos.getState().adoptSeries(floor(businessId, 2, { tax: 999 }));
    assert.equal(sellOne()?.invoice?.no, "3-000002");
  });

  it("puts the business customer and allocation number on the invoice, then clears them", () => {
    const businessId = pairedRegister(2);
    usePos.getState().adoptSeries(floor(businessId, 2));
    usePos.getState().setInvoiceCustomer({ name: "  חברה  בע״מ ", taxId: "51-234567-8", address: "הרצל 1" }, "12-345-678");
    const sale = sellOne();
    assert.deepEqual(sale?.invoice?.customer, { name: "חברה בע״מ", taxId: "512345678", address: "הרצל 1" });
    assert.equal(sale?.invoice?.allocationNo, "12345678");
    assert.equal(usePos.getState().invoiceCustomer, null);
    assert.equal(sellOne()?.invoice?.customer, undefined);
  });

  it("cancels an issued invoice only with a credit invoice in its own series", () => {
    const businessId = pairedRegister(2);
    usePos.getState().adoptSeries(floor(businessId, 2, { tax: 20, credit: 4 }));
    const sale = sellOne();
    assert.ok(sale?.invoice);
    usePos.getState().voidSale(sale.id);
    assert.equal(usePos.getState().sales.find((item) => item.id === sale.id)?.voided, false);
    const note = usePos.getState().refundSale({ saleId: sale.id, lines: [{ index: 0, qty: 1 }], tenders: [{ method: "card", tendered: sale.total }] });
    assert.ok(note?.invoice);
    assert.equal(note.invoice.type, "tax-credit-invoice");
    assert.equal(note.invoice.no, "2-000005");
    assert.equal(note.invoice.creditOfNo, sale.invoice.no);
  });

  it("numbers Z reports per register and keeps running totals that never reset", () => {
    const businessId = pairedRegister(2);
    usePos.getState().adoptSeries(floor(businessId, 2, { tax: 50, z: 9, grandSales: 1000, grandCredits: 50 }));
    const a = sellOne();
    const b = sellOne();
    assert.ok(a && b);
    const report = usePos.getState().closeZ(0, 0);
    assert.ok(report);
    assert.equal(report.zSeq, 10);
    assert.equal(report.number, 10);
    assert.equal(report.firstDocNo, "2-000051");
    assert.equal(report.lastDocNo, "2-000052");
    assert.equal(report.grandSales, Math.round((1000 + a.amountDue + b.amountDue) * 100) / 100);
    assert.equal(report.grandCredits, 50);
    assert.equal(usePos.getState().invoiceSeries?.z, 10);
    // After a reinstall the Z series and the running total come back from the cloud's documents.
    const fromDocs = floorFromDocs(businessId, 2, usePos.getState().sales, usePos.getState().zReports);
    assert.equal(fromDocs.z, 10);
    assert.equal(fromDocs.tax, 52);
    assert.equal(fromDocs.grandSales, report.grandSales);
  });

  it("only closes this register's sales into its Z", () => {
    const businessId = pairedRegister(2);
    usePos.getState().adoptSeries(floor(businessId, 2));
    const own = sellOne();
    assert.ok(own);
    const other = { ...own, id: "other-register-sale", registerNo: 3, invoice: { ...own.invoice!, series: 3, seq: 1, no: "3-000001" } };
    usePos.setState({ sales: [other, ...usePos.getState().sales] });
    const report = usePos.getState().closeZ(0, 0);
    assert.ok(report);
    assert.equal(usePos.getState().sales.find((item) => item.id === other.id)?.zId, null);
  });

  it("marks the first printed copy as the original and later prints as copies", () => {
    const businessId = pairedRegister(2);
    usePos.getState().adoptSeries(floor(businessId, 2));
    const sale = sellOne(2);
    assert.ok(sale);
    assert.equal(copyMark(sale, "print"), "מקור");
    usePos.getState().queuePrint(sale);
    const stored = usePos.getState().sales.find((item) => item.id === sale.id);
    assert.equal(stored?.originalBy, "print");
    assert.equal(copyMark(stored!, "print"), "העתק נאמן למקור");
    assert.equal(copyMark(stored!, "digital"), "העתק נאמן למקור");
    assert.ok(usePos.getState().outbox.some((doc) => doc.kind === "sale" && doc.id.endsWith(sale.id) && (doc.doc as { originalBy?: string }).originalBy === "print"));
  });

  it("prints every field a tax invoice needs", () => {
    const businessId = pairedRegister(2);
    usePos.getState().adoptSeries(floor(businessId, 2));
    usePos.getState().setInvoiceCustomer({ name: "לקוח עסקי", taxId: "123456782", address: "" }, "987654321");
    const sale = sellOne(2);
    assert.ok(sale);
    const text = receiptPrintLines(sale).map((line) => line.text).join("\n");
    for (const expected of [
      "חשבונית מס קבלה 2-000001",
      "מקור",
      "עוסק מורשה",
      "לכבוד לקוח עסקי",
      "ח.פ. / ע.מ. 123456782",
      "2 × ",
      "סה״כ לפני מע״מ",
      `מע״מ ${sale.vatRate}%`,
      "סה״כ לתשלום",
      "שולם",
      "מספר הקצאה 987654321",
    ]) {
      assert.ok(text.includes(expected), `missing ${expected}`);
    }
    assert.ok(!text.includes("קבלה פנימית"));
    assert.match(text, /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
    assert.ok(receiptPrintLines(sale, "digital").some((line) => line.text === "מסמך ממוחשב"));
  });

  it("keeps the internal receipt wording on a device that is not a paired register", () => {
    pairedRegister(2);
    usePos.setState({ registerNo: null, registerBusinessId: "" });
    const sale = sellOne();
    assert.ok(sale);
    assert.equal(sale.invoice, undefined);
    assert.ok(receiptPrintLines(sale).some((line) => line.text.includes("קבלה פנימית")));
  });
});

describe("invoice helpers", () => {
  it("formats document numbers with the series first", () => {
    assert.equal(formatDocNo(2, 145), "2-000145");
    assert.equal(formatDocNo(12, 1234567), "12-1234567");
  });

  it("checks Israeli ID and company numbers", () => {
    assert.equal(validIsraeliId("123456782"), true);
    assert.equal(validIsraeliId("123456789"), false);
    assert.equal(validIsraeliId("000000000"), false);
  });

  it("asks for an allocation number only for a business customer above the threshold", () => {
    assert.equal(needsAllocation(ALLOCATION_THRESHOLD + 1, { name: "x", taxId: "123456782", address: "" }), true);
    assert.equal(needsAllocation(ALLOCATION_THRESHOLD, { name: "x", taxId: "123456782", address: "" }), false);
    assert.equal(needsAllocation(ALLOCATION_THRESHOLD + 1, null), false);
  });

  it("reads the server floor defensively and merges by maximum", () => {
    assert.equal(readSeriesFloor({ businessId: "b", registerNo: 0 }), null);
    const read = readSeriesFloor({ businessId: "b", registerNo: 1, tax: "7", credit: -3, z: 2.9, grandSales: "10.555" });
    assert.deepEqual(read, { businessId: "b", registerNo: 1, tax: 7, credit: 0, z: 2, grandSales: 10.56, grandCredits: 0 });
    const merged = mergeSeries({ ...read!, tax: 9, confirmedAt: "x" }, { ...read!, tax: 3, z: 5 }, "now");
    assert.equal(merged.tax, 9);
    assert.equal(merged.z, 5);
    assert.equal(merged.confirmedAt, "now");
  });
});

describe("older server", () => {
  it("keeps selling with internal receipts when the server sends no series at all", () => {
    pairedRegister(4);
    usePos.getState().adoptSeries(null, false);
    assert.equal(invoiceBlocker(usePos.getState()), null);
    const sale = sellOne();
    assert.ok(sale);
    assert.equal(sale.invoice, undefined);
    usePos.getState().adoptSeries(null, true);
    assert.ok(invoiceBlocker(usePos.getState()));
  });
});
