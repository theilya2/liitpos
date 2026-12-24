import { formatDiscountAmount } from "@/lib/pos/discount-line";
import { formatDay, formatILS } from "@/lib/pos/money";
import { DEFAULT_PRINTER_NAME, normalizePrintSettings, type PrintLine } from "@/lib/pos/printer";
import { formatRegisterTime, registerCaption } from "@/lib/pos/register";
import { METHOD_LABEL, type PrinterConfig, type PrinterKind, type PrinterRole, type Sale, type SaleLine, type Settings, type ZReport } from "@/lib/pos/types";

/**
 * Printers. A USB printer belongs to the device it is plugged into and is kept
 * on that device. A network printer can be shared: it is stored in the
 * business settings and every register and kiosk of the business uses it.
 */
export type { PrinterConfig, PrinterKind, PrinterRole };

export const ROLE_LABEL: Record<PrinterRole, string> = {
  receipt: "קבלות ללקוח",
  kitchen: "כרטיסי מטבח",
  z: "דוח Z",
};

export const DEFAULT_NET_PORT = 9100;
export const LEGACY_PRINTER_ID = "legacy";
const ROLES: PrinterRole[] = ["receipt", "kitchen", "z"];
const MAX_PRINTERS = 8;

/** IPv4 or a plain host name. Ports, paths and schemes are not accepted. */
export function validHost(value: string): boolean {
  const host = value.trim();
  if (!host || host.length > 253) return false;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) return ipv4.slice(1).every((part) => Number(part) <= 255);
  if (/^[\d.]+$/.test(host)) return false;
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(host);
}

export function validPort(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 65535;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function newPrinterId(): string {
  return `pr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Fills missing fields, drops what cannot be used. Returns null for an entry that cannot print. */
export function normalizePrinter(raw: unknown): PrinterConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const kind: PrinterKind = source.kind === "network" ? "network" : "usb";
  const host = text(source.host, 253);
  const port = Number(source.port);
  if (kind === "network" && !validHost(host)) return null;
  const roles = Array.isArray(source.roles) ? ROLES.filter((role) => (source.roles as unknown[]).includes(role)) : [];
  const categories = Array.isArray(source.categories)
    ? [...new Set(source.categories.filter((item): item is string => typeof item === "string" && item.length > 0))].slice(0, 50)
    : [];
  return {
    id: text(source.id, 40) || newPrinterId(),
    label: text(source.label, 24) || (kind === "network" ? "מדפסת רשת" : "מדפסת USB"),
    kind,
    usbName: kind === "usb" ? text(source.usbName, 64) : "",
    usbPath: kind === "usb" ? text(source.usbPath, 128) : "",
    host: kind === "network" ? host : "",
    port: kind === "network" ? (validPort(port) ? port : DEFAULT_NET_PORT) : DEFAULT_NET_PORT,
    paperMm: source.paperMm === 58 ? 58 : 80,
    roles,
    categories,
    drawer: source.drawer === true,
  };
}

export function normalizePrinters(raw: unknown): PrinterConfig[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PrinterConfig[] = [];
  for (const item of raw) {
    const printer = normalizePrinter(item);
    if (!printer || seen.has(printer.id)) continue;
    seen.add(printer.id);
    out.push(printer);
    if (out.length >= MAX_PRINTERS) break;
  }
  return out;
}

/**
 * Until someone edits the list on this device, the register keeps the single
 * USB printer from the older settings: same name, paper and drawer.
 */
export function legacyPrinter(settings: Partial<Settings>): PrinterConfig {
  const prefs = normalizePrintSettings(settings);
  return {
    id: LEGACY_PRINTER_ID,
    label: "קבלות",
    kind: "usb",
    usbName: prefs.printerName || DEFAULT_PRINTER_NAME,
    usbPath: "",
    host: "",
    port: DEFAULT_NET_PORT,
    paperMm: prefs.paperWidth,
    roles: ["receipt"],
    categories: [],
    drawer: true,
  };
}

/**
 * The business-wide list: network printers only, and never a cash drawer,
 * because a drawer is plugged into one register.
 */
export function normalizeSharedPrinters(raw: unknown): PrinterConfig[] {
  return normalizePrinters(raw)
    .filter((printer) => printer.kind === "network")
    .map((printer) => ({ ...printer, drawer: false }));
}

function addressKey(printer: PrinterConfig): string {
  return `${printer.host.toLowerCase()}:${printer.port}`;
}

/**
 * What this device prints to: its own printers (null means "never edited
 * here", so the older single USB printer applies), then the business's shared
 * network printers, minus the ones this device switched off and any address
 * the device already has on its own list.
 */
export function effectivePrinters(stored: PrinterConfig[] | null | undefined, settings: Partial<Settings>, skipped: string[] = []): PrinterConfig[] {
  const local = stored == null ? [legacyPrinter(settings)] : normalizePrinters(stored);
  const localIds = new Set(local.map((printer) => printer.id));
  const taken = new Set(local.filter((printer) => printer.kind === "network").map(addressKey));
  const shared = normalizeSharedPrinters(settings.printers ?? [])
    .filter((printer) => !skipped.includes(printer.id) && !localIds.has(printer.id) && !taken.has(addressKey(printer)))
    .map((printer) => ({ ...printer, shared: true }));
  return [...local, ...shared];
}

/** Shared printers for the settings screen, including the ones this device switched off. */
export function sharedPrintersOf(settings: Partial<Settings>): PrinterConfig[] {
  return normalizeSharedPrinters(settings.printers ?? []).map((printer) => ({ ...printer, shared: true }));
}

/** Strips the runtime marker before a printer is stored. */
export function storedPrinter(printer: PrinterConfig): PrinterConfig {
  const { shared: _shared, ...rest } = printer;
  return rest;
}

export function printersFor(role: PrinterRole, printers: PrinterConfig[]): PrinterConfig[] {
  return printers.filter((printer) => printer.roles.includes(role));
}

/** The printer that kicks the drawer: one marked for it, the receipt printer first. */
export function drawerPrinter(printers: PrinterConfig[]): PrinterConfig | null {
  const marked = printers.filter((printer) => printer.drawer);
  return marked.find((printer) => printer.roles.includes("receipt")) ?? marked[0] ?? null;
}

export function printerAddress(printer: PrinterConfig): string {
  if (printer.kind === "network") return printer.port === DEFAULT_NET_PORT ? printer.host : `${printer.host}:${printer.port}`;
  return printer.usbName ? `USB · ${printer.usbName}` : "USB · המדפסת הראשונה";
}

/** Only orders that go to the kitchen screen also get a kitchen ticket. */
export function goesToKitchen(sale: Pick<Sale, "kioskStatus" | "voided" | "kind">): boolean {
  return Boolean(sale.kioskStatus) && !sale.voided && sale.kind !== "credit";
}

export function kitchenLinesFor(sale: Pick<Sale, "lines">, printer: Pick<PrinterConfig, "categories">, categoryOf: (productId: string | null) => string | null): SaleLine[] {
  if (!printer.categories.length) return sale.lines;
  const wanted = new Set(printer.categories);
  return sale.lines.filter((line) => {
    const category = categoryOf(line.productId);
    return category !== null && wanted.has(category);
  });
}

function clip(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Line names repeat the modifiers ("לאטה · גדול"); the ticket lists them on their own row. */
function baseName(name: string, modifiers: string[]): string {
  if (!modifiers.length) return name;
  const parts = name.split(" · ");
  return parts.filter((part) => !modifiers.includes(part)).join(" · ") || name;
}

/**
 * Kitchen ticket: big order number, where it came from, then each item with
 * its quantity and options. No prices.
 */
export function kitchenTicketLines(sale: Sale, lines: SaleLine[], station: string, reprint = false): PrintLine[] {
  const out: PrintLine[] = [];
  if (reprint) out.push({ text: "הדפסה חוזרת", align: "center", bold: true, size: "sm" });
  out.push({ text: `הזמנה ${sale.number}`, align: "center", bold: true, size: "xl" });
  const from = sale.channel === "kiosk" ? "קיוסק" : registerCaption(sale.registerNo, sale.registerName) || "קופה";
  out.push({ text: `${from} · ${formatRegisterTime(sale.createdAt)}`, align: "center", size: "sm" });
  if (station) out.push({ text: clip(station, 24), align: "center", size: "sm" });
  out.push({ text: "", align: "center", size: "sm" });
  for (const line of lines) {
    const modifiers = (line.modifiers ?? []).map((item) => item.name);
    out.push({ text: `${line.qty} × ${clip(baseName(line.name, modifiers), 30)}`, align: "right", bold: true, size: "lg" });
    if (modifiers.length) out.push({ text: `   ${clip(modifiers.join(" · "), 44)}`, align: "right" });
  }
  out.push({ text: "", align: "center", size: "sm" });
  const count = lines.reduce((sum, line) => sum + line.qty, 0);
  out.push({ text: `${count} פריטים`, align: "center", size: "sm" });
  return out.slice(0, 80);
}

/** Z report for a thermal printer. The expected-cash row is for managers only, as on screen. */
export function zPrintLines(report: ZReport, showExpected: boolean): PrintLine[] {
  const row = (label: string, value: string, bold = false): PrintLine => ({ text: `${label}\t${value}`, align: "split", ...(bold ? { bold: true } : {}) });
  const out: PrintLine[] = [
    { text: "דוח Z", align: "center", size: "sm" },
    { text: clip(report.storeName, 32), align: "center", bold: true, size: "lg" },
    { text: `מספר ${report.registerNo && typeof report.zSeq === "number" ? `${report.registerNo}-${report.zSeq}` : report.number}`, align: "center", bold: true },
  ];
  if (report.registerNo) out.push({ text: registerCaption(report.registerNo, report.registerName), align: "center", size: "sm" });
  out.push({ text: formatDay(report.closedAt), align: "center", size: "sm" });
  out.push({ text: `נסגר על ידי ${report.closedBy || "—"}`, align: "center", size: "sm" });
  out.push({ text: "", align: "center", size: "sm" });
  out.push(row("עסקאות", String(report.salesCount)));
  out.push(row("ביטולים", String(report.voidCount)));
  if (typeof report.creditCount === "number") out.push(row("תעודות זיכוי", String(report.creditCount)));
  if (typeof report.grossTurnover === "number") out.push(row("מחזור מכירות", formatILS(report.grossTurnover)));
  if (typeof report.creditTotal === "number" && report.creditTotal > 0) out.push(row("זיכויים", formatILS(report.creditTotal)));
  out.push(row(typeof report.creditCount === "number" ? "מחזור נטו" : "מחזור", formatILS(report.turnover), true));
  for (const line of report.promoLines ?? []) out.push(row(clip(`מבצע · ${line.name}`, 28), formatILS(line.amount)));
  if (typeof report.promoTotal === "number" && report.promoTotal > 0 && !(report.promoLines ?? []).length) out.push(row("מבצעים", formatILS(report.promoTotal)));
  for (const line of report.discountLines ?? []) out.push(row(clip(line.name, 28), formatDiscountAmount(line.amount)));
  if (typeof report.discountTotal === "number" && report.discountTotal > 0 && !(report.discountLines ?? []).length) out.push(row("הנחות", formatDiscountAmount(report.discountTotal)));
  out.push(row("מע״מ", formatILS(report.vat)));
  out.push(row("לפני מע״מ", formatILS(report.net)));
  if (report.firstDocNo || report.firstCreditNo || typeof report.grandSales === "number") {
    out.push({ text: "", align: "center", size: "sm" });
    if (report.firstDocNo) out.push(row("חשבוניות מס קבלה", `${report.firstDocNo}-${report.lastDocNo ?? report.firstDocNo}`));
    if (report.firstCreditNo) out.push(row("חשבוניות מס זיכוי", `${report.firstCreditNo}-${report.lastCreditNo ?? report.firstCreditNo}`));
    if (typeof report.grandSales === "number") out.push(row("מונה מצטבר · מכירות", formatILS(report.grandSales)));
    if (typeof report.grandCredits === "number") out.push(row("מונה מצטבר · זיכויים", formatILS(report.grandCredits)));
  }
  out.push({ text: "", align: "center", size: "sm" });
  for (const method of report.byMethod) {
    out.push(row(METHOD_LABEL[method.method] ?? method.method, formatILS(method.total)));
    if (method.refunds) out.push(row(`${METHOD_LABEL[method.method] ?? method.method} · זיכוי`, formatILS(method.refunds)));
  }
  out.push({ text: "", align: "center", size: "sm" });
  out.push(row("יתרת פתיחה", formatILS(report.openingFloat)));
  out.push(row("מזומן נטו", formatILS(report.cashTaken)));
  if (report.cashRefunds) out.push(row("החזר מזומן", formatILS(report.cashRefunds)));
  if (report.paidIn) out.push(row("הכנסות לקופה", formatILS(report.paidIn)));
  if (report.paidOut) out.push(row("הוצאות מהקופה", formatILS(report.paidOut)));
  if (showExpected) out.push(row("צפוי במגירה", formatILS(report.cashExpected)));
  out.push(row("נספר בפועל", formatILS(report.cashCounted)));
  out.push(row("הפרש", formatILS(report.variance), true));
  out.push(row("נשאר למחר", formatILS(report.leftInDrawer)));
  out.push(row("פתיחות מגירה", String(report.drawerOpens)));
  out.push({ text: "", align: "center", size: "sm" });
  out.push({ text: "הדוח סוגר את המשמרת.", align: "center", size: "sm" });
  return out.slice(0, 80);
}

export type PrintFailure = "offline" | "refused" | "timeout" | "no-printer" | "no-permission" | "write-failed" | "browser" | "error";

/** Hebrew line for a failed print, naming the printer and what to check. */
export function failureText(printer: Pick<PrinterConfig, "label" | "kind" | "host" | "port" | "usbName">, reason: string): string {
  const name = `"${printer.label}"`;
  if (printer.kind === "network") {
    const where = printer.port === DEFAULT_NET_PORT ? printer.host : `${printer.host}:${printer.port}`;
    if (reason === "browser") return `מדפסת ${name} היא מדפסת רשת, והיא עובדת רק באפליקציה של Liitpos.`;
    if (reason === "refused") return `מדפסת ${name} דחתה את החיבור בכתובת ${where}. בודקים את הפורט (בדרך כלל 9100).`;
    if (reason === "timeout" || reason === "offline") return `מדפסת ${name} לא עונה בכתובת ${where}. בודקים שהיא דולקת ומחוברת לאותה רשת.`;
    return `ההדפסה למדפסת ${name} בכתובת ${where} נכשלה.`;
  }
  if (reason === "browser") return `מדפסת ${name} מחוברת ב-USB, והיא עובדת רק באפליקציה של Liitpos.`;
  if (reason === "no-printer") return `לא נמצאה מדפסת USB${printer.usbName ? ` בשם ${printer.usbName}` : ""} עבור ${name}. בודקים את הכבל.`;
  if (reason === "no-permission") return `למדפסת ${name} אין עדיין הרשאת USB. מאשרים אותה בהגדרות המדפסות.`;
  return `ההדפסה למדפסת ${name} נכשלה. בודקים שהיא דולקת ויש בה נייר.`;
}
