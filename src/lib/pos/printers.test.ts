import assert from "node:assert/strict";
import test from "node:test";
import { applyDocs, settingsDoc } from "@/lib/pos/docs.ts";
import { cloneSettings, emptyBranch } from "@/lib/pos/seed.ts";
import {
  DEFAULT_NET_PORT,
  LEGACY_PRINTER_ID,
  drawerPrinter,
  effectivePrinters,
  failureText,
  goesToKitchen,
  kitchenLinesFor,
  kitchenTicketLines,
  legacyPrinter,
  normalizePrinter,
  normalizePrinters,
  normalizeSharedPrinters,
  printerAddress,
  printersFor,
  sharedPrintersOf,
  storedPrinter,
  validHost,
  zPrintLines,
  type PrinterConfig,
} from "@/lib/pos/printers.ts";
import type { Sale, ZReport } from "@/lib/pos/types.ts";

function printer(partial: Partial<PrinterConfig> = {}): PrinterConfig {
  return {
    id: "p1",
    label: "קבלות",
    kind: "usb",
    usbName: "",
    usbPath: "",
    host: "",
    port: DEFAULT_NET_PORT,
    paperMm: 80,
    roles: ["receipt"],
    categories: [],
    drawer: false,
    ...partial,
  };
}

function sale(partial: Partial<Sale> = {}): Sale {
  return {
    id: "s1",
    number: 41,
    createdAt: "2026-12-19T10:30:00.000Z",
    lines: [
      { productId: "latte", name: "לאטה · גדול", unitPrice: 16, qty: 2, lineTotal: 32, modifiers: [{ groupId: "g", optionId: "o", name: "גדול", price: 2 }] },
      { productId: "toast", name: "טוסט", unitPrice: 30, qty: 1, lineTotal: 30 },
      { productId: null, name: "פריט כללי", unitPrice: 5, qty: 1, lineTotal: 5 },
    ],
    discountAmount: 0,
    total: 67,
    vatRate: 18,
    vatAmount: 10.22,
    net: 56.78,
    method: "cash",
    amountDue: 67,
    rounding: 0,
    tendered: 67,
    change: 0,
    voided: false,
    zId: null,
    cashierName: "נועה",
    business: cloneSettings(),
    channel: "kiosk",
    kioskStatus: "new",
    ...partial,
  };
}

test("a device that never edited its printers keeps the single USB printer from settings", () => {
  const settings = { ...cloneSettings(), printerName: "TM-T20", paperWidth: 58 as const };
  const list = effectivePrinters(null, settings);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, LEGACY_PRINTER_ID);
  assert.equal(list[0].kind, "usb");
  assert.equal(list[0].usbName, "TM-T20");
  assert.equal(list[0].paperMm, 58);
  assert.deepEqual(list[0].roles, ["receipt"]);
  assert.equal(list[0].drawer, true);
  assert.equal(legacyPrinter({}).usbName, "Default");
  assert.equal(legacyPrinter({}).paperMm, 80);
  // Once edited, the stored list wins, even an empty one.
  assert.deepEqual(effectivePrinters([], settings), []);
  assert.equal(effectivePrinters([printer({ id: "x" })], settings)[0].id, "x");
});

test("network printers need a usable address; ports fall back to 9100", () => {
  assert.equal(validHost("192.168.1.50"), true);
  assert.equal(validHost("printer.local"), true);
  assert.equal(validHost("300.1.1.1"), false);
  assert.equal(validHost("192.168.1"), false);
  assert.equal(validHost("http://192.168.1.5"), false);
  assert.equal(validHost("1.2.3.4:9100"), false);
  assert.equal(validHost(""), false);
  assert.equal(normalizePrinter({ kind: "network", host: "bad host" }), null);
  const net = normalizePrinter({ kind: "network", host: " 10.0.0.7 ", port: 70000, roles: ["kitchen", "nope"], usbName: "x" });
  assert.ok(net);
  assert.equal(net.host, "10.0.0.7");
  assert.equal(net.port, 9100);
  assert.deepEqual(net.roles, ["kitchen"]);
  assert.equal(net.usbName, "");
  assert.equal(net.label, "מדפסת רשת");
  assert.equal(printerAddress(net), "10.0.0.7");
  assert.equal(printerAddress({ ...net, port: 9101 }), "10.0.0.7:9101");
});

test("normalizePrinters drops broken and duplicate entries", () => {
  const list = normalizePrinters([printer(), printer(), { kind: "network", host: "" }, null, printer({ id: "p2", paperMm: 57 as 58 })]);
  assert.deepEqual(
    list.map((item) => item.id),
    ["p1", "p2"],
  );
  assert.equal(list[1].paperMm, 80);
  assert.deepEqual(normalizePrinters("nope"), []);
});

test("roles pick the printers, and the drawer goes to the marked receipt printer", () => {
  const receipt = printer({ id: "r", drawer: true });
  const kitchen = printer({ id: "k", kind: "network", host: "10.0.0.9", roles: ["kitchen", "z"] });
  const bar = printer({ id: "b", kind: "network", host: "10.0.0.10", roles: ["kitchen"], drawer: true });
  assert.deepEqual(printersFor("kitchen", [receipt, kitchen, bar]).map((item) => item.id), ["k", "b"]);
  assert.deepEqual(printersFor("z", [receipt, kitchen, bar]).map((item) => item.id), ["k"]);
  assert.equal(drawerPrinter([bar, receipt])?.id, "r");
  assert.equal(drawerPrinter([bar])?.id, "b");
  assert.equal(drawerPrinter([kitchen]), null);
});

test("kitchen tickets cover live orders only, filtered by category", () => {
  assert.equal(goesToKitchen(sale()), true);
  assert.equal(goesToKitchen(sale({ kioskStatus: null })), false);
  assert.equal(goesToKitchen(sale({ voided: true })), false);
  assert.equal(goesToKitchen(sale({ kind: "credit" })), false);
  const categoryOf = (id: string | null) => (id === "latte" ? "drinks" : id === "toast" ? "food" : null);
  assert.equal(kitchenLinesFor(sale(), printer({ categories: [] }), categoryOf).length, 3);
  assert.deepEqual(kitchenLinesFor(sale(), printer({ categories: ["drinks"] }), categoryOf).map((line) => line.productId), ["latte"]);
  assert.deepEqual(kitchenLinesFor(sale(), printer({ categories: ["pizza"] }), categoryOf), []);
});

test("a kitchen ticket shows the order number, items and options, and no prices", () => {
  const order = sale();
  const lines = kitchenTicketLines(order, order.lines.slice(0, 2), "בר");
  const text = lines.map((line) => line.text).join("\n");
  assert.equal(lines[0].text, "הזמנה 41");
  assert.equal(lines[0].size, "xl");
  assert.match(text, /קיוסק/);
  assert.match(text, /בר/);
  assert.match(text, /2 × לאטה/);
  assert.doesNotMatch(text, /2 × לאטה · גדול/);
  assert.match(text, /גדול/);
  assert.match(text, /1 × טוסט/);
  assert.match(text, /3 פריטים/);
  assert.doesNotMatch(text, /₪|32|30\.00/);
  assert.equal(kitchenTicketLines(order, order.lines, "", true)[0].text, "הדפסה חוזרת");
  const register = kitchenTicketLines(sale({ channel: "register", registerNo: 2, registerName: "" }), order.lines, "");
  assert.doesNotMatch(register.map((line) => line.text).join("\n"), /קיוסק/);
});

test("the printed Z shows the expected drawer amount to managers only", () => {
  const report: ZReport = {
    id: "z1",
    number: 7,
    closedAt: "2026-12-19T20:00:00.000Z",
    closedBy: "דנה",
    storeName: "קפה",
    from: "2026-12-19T06:00:00.000Z",
    to: "2026-12-19T20:00:00.000Z",
    salesCount: 10,
    voidCount: 1,
    turnover: 500,
    vat: 76.27,
    net: 423.73,
    byMethod: [{ method: "cash", total: 200 }, { method: "card", total: 300 }],
    openingFloat: 300,
    cashTaken: 200,
    cashExpected: 500,
    cashCounted: 495,
    variance: -5,
    leftInDrawer: 300,
    drawerOpens: 4,
  };
  const staff = zPrintLines(report, false).map((line) => line.text).join("\n");
  const manager = zPrintLines(report, true).map((line) => line.text).join("\n");
  assert.match(staff, /דוח Z/);
  assert.match(staff, /נספר בפועל/);
  assert.doesNotMatch(staff, /צפוי במגירה/);
  assert.match(manager, /צפוי במגירה/);
  assert.ok(zPrintLines(report, true).length <= 80);
});

test("failure messages name the printer and what to check", () => {
  const net = printer({ label: "מטבח", kind: "network", host: "192.168.1.50" });
  assert.match(failureText(net, "timeout"), /מטבח.*לא עונה.*192\.168\.1\.50/);
  assert.match(failureText(net, "refused"), /9100/);
  assert.match(failureText(net, "browser"), /באפליקציה של Liitpos/);
  assert.match(failureText(printer({ usbName: "TM-T20" }), "no-printer"), /TM-T20/);
  assert.match(failureText(printer(), "no-permission"), /הרשאת USB/);
});

test("shared network printers reach every device; USB and drawers stay on the register", () => {
  const kitchen = printer({ id: "k", label: "מטבח", kind: "network", host: "192.168.1.60", roles: ["kitchen"], drawer: true });
  const usb = printer({ id: "u", kind: "usb", usbName: "TM" });
  const shared = normalizeSharedPrinters([kitchen, usb]);
  assert.deepEqual(shared.map((item) => item.id), ["k"]);
  assert.equal(shared[0].drawer, false);
  const settings = { ...cloneSettings(), printers: [kitchen] };
  // A device that never edited its list: the old USB printer plus the shared kitchen printer.
  const fresh = effectivePrinters(null, settings);
  assert.deepEqual(fresh.map((item) => [item.id, item.shared === true]), [[LEGACY_PRINTER_ID, false], ["k", true]]);
  // A device that switched the shared printer off.
  assert.deepEqual(effectivePrinters(null, settings, ["k"]).map((item) => item.id), [LEGACY_PRINTER_ID]);
  // A device that already has the same address on its own list keeps its own entry.
  const own = printer({ id: "mine", kind: "network", host: "192.168.1.60", roles: ["kitchen"] });
  assert.deepEqual(effectivePrinters([own], settings).map((item) => item.id), ["mine"]);
  assert.deepEqual(sharedPrintersOf(settings).map((item) => item.shared), [true]);
  assert.equal("shared" in storedPrinter({ ...kitchen, shared: true }), false);
  assert.deepEqual(effectivePrinters([usb], { ...cloneSettings() }).map((item) => item.id), ["u"]);
});

test("shared printers survive the settings sync to another register", () => {
  const kitchen = printer({ id: "k", label: "מטבח", kind: "network", host: "192.168.1.60", roles: ["kitchen"] });
  const settings = { ...cloneSettings(), printers: [kitchen, printer({ id: "u" })] };
  const before = emptyBranch("biz", cloneSettings());
  const doc = settingsDoc("biz", settings, "2026-12-19T15:00:00.000Z");
  const applied = applyDocs({ stores: [before], staff: [], activeStoreId: "biz", outbox: [], docs: [JSON.parse(JSON.stringify(doc))] });
  const synced = applied.stores[0].settings.printers ?? [];
  assert.deepEqual(synced.map((item) => item.id), ["k"]);
  assert.equal(synced[0].host, "192.168.1.60");
});
