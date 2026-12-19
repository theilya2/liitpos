import { documentRef, INVOICE_TITLE } from "@/lib/pos/invoice";
import { roundMoney } from "@/lib/pos/money";
import { registerCaption } from "@/lib/pos/register";
import { isCredit, tendersOf, zFigures } from "@/lib/pos/tender";
import { jerusalemDayKey, jerusalemMonth, jerusalemParts, monthLabel, shiftMonth } from "@/lib/pos/timeclock";
import { METHOD_LABEL, PAYMENT_METHODS, type BusinessSnapshot, type CashMove, type PaymentMethod, type Sale, type ZReport } from "@/lib/pos/types";
import { buildXlsx, type XlsxCell, type XlsxSheet } from "@/lib/pos/xlsx";

/**
 * Monthly file for the accountant: one workbook with a summary, daily totals,
 * every receipt and credit note, the Z reports and the cash moves.
 * Months follow Israel time, so a sale at 00:30 on the 1st lands in the new month.
 */

export type AccountantInput = {
  month: string;
  business: BusinessSnapshot;
  vatRate: number;
  sales: Sale[];
  zReports: ZReport[];
  cashMoves: CashMove[];
  /** Who made the file, shown on the summary. */
  preparedBy?: string;
  now?: Date;
};

export type AccountantData = {
  month: string;
  sheets: XlsxSheet[];
  counts: { receipts: number; credits: number; voided: number; zReports: number; openShift: number };
  turnover: number;
  vat: number;
};

const EPS = 0.001;

function monthOf(iso: string): string | null {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? jerusalemMonth(at) : null;
}

function dayOf(iso: string): string {
  return jerusalemDayKey(Date.parse(iso));
}

function timeOf(iso: string): string {
  const p = jerusalemParts(Date.parse(iso));
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(days).padStart(2, "0")}`;
}

function money(value: number, bold = false): XlsxCell {
  return { money: roundMoney(value), bold };
}

function methodTotals(sale: Sale): Map<PaymentMethod, number> {
  const totals = new Map<PaymentMethod, number>();
  for (const line of tendersOf(sale)) totals.set(line.method, roundMoney((totals.get(line.method) ?? 0) + line.amount));
  return totals;
}

/** "2-14" for a register's own Z series, the old shared number otherwise. */
export function zLabel(report: Pick<ZReport, "number" | "registerNo" | "zSeq">): string {
  return report.registerNo && typeof report.zSeq === "number" ? `${report.registerNo}-${report.zSeq}` : String(report.number);
}

function docType(sale: Sale): string {
  if (sale.invoice) return INVOICE_TITLE[sale.invoice.type];
  return isCredit(sale) ? "תעודת זיכוי" : "קבלה";
}

function originalLabel(sale: Sale): string {
  if (!sale.invoice) return "";
  if (sale.originalBy === "print") return "הודפס";
  if (sale.originalBy === "digital") return "נשלח דיגיטלית";
  return "לא נמסר";
}

/** Tax documents by series ("2-000001 עד 2-000145"), then older documents by their internal number. */
function documentRange(list: Sale[]): string {
  const parts: string[] = [];
  const bySeries = new Map<number, Sale[]>();
  const old: number[] = [];
  for (const sale of list) {
    if (sale.invoice) bySeries.set(sale.invoice.series, [...(bySeries.get(sale.invoice.series) ?? []), sale]);
    else old.push(sale.number);
  }
  for (const [, group] of [...bySeries.entries()].sort(([a], [b]) => a - b)) {
    const sorted = [...group].sort((a, b) => (a.invoice?.seq ?? 0) - (b.invoice?.seq ?? 0));
    const first = sorted[0].invoice?.no ?? "";
    const last = sorted[sorted.length - 1].invoice?.no ?? "";
    parts.push(first === last ? first : `${first} עד ${last}`);
  }
  if (old.length) {
    old.sort((a, b) => a - b);
    const range = old[0] === old[old.length - 1] ? String(old[0]) : `${old[0]} עד ${old[old.length - 1]}`;
    parts.push(bySeries.size ? `לפני חשבוניות: ${range}` : range);
  }
  return parts.join("; ");
}

function sign(sale: Sale): number {
  return isCredit(sale) ? -1 : 1;
}

function discountOf(sale: Sale): number {
  return roundMoney((sale.promoAmount ?? 0) + (sale.discountAmount ?? 0));
}

export function salesInMonth(sales: Sale[], month: string): Sale[] {
  return sales
    .filter((sale) => monthOf(sale.createdAt) === month)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.number - b.number);
}

export function buildAccountantData(input: AccountantInput): AccountantData {
  const { month, business } = input;
  const now = input.now ?? new Date();
  const docs = salesInMonth(input.sales, month);
  const zReports = input.zReports
    .filter((report) => monthOf(report.closedAt) === month)
    .sort((a, b) => a.closedAt.localeCompare(b.closedAt) || a.number - b.number);
  const cashMoves = input.cashMoves
    .filter((move) => monthOf(move.at) === month)
    .sort((a, b) => a.at.localeCompare(b.at));
  const zNumber = new Map(input.zReports.map((report) => [report.id, zLabel(report)]));

  const live = docs.filter((sale) => !sale.voided);
  const receipts = live.filter((sale) => !isCredit(sale));
  const credits = live.filter(isCredit);
  const voided = docs.filter((sale) => sale.voided);
  const figures = zFigures(docs);
  const methods = PAYMENT_METHODS.filter((method) => figures.byMethod.some((row) => row.method === method));
  const openShift = live.filter((sale) => !sale.zId).length;
  const promoTotal = roundMoney(receipts.reduce((sum, sale) => sum + (sale.promoAmount ?? 0), 0));
  const manualTotal = roundMoney(receipts.reduce((sum, sale) => sum + (sale.discountAmount ?? 0), 0));

  // VAT split by rate, so a month that crosses a rate change still adds up.
  const byRate = new Map<number, { gross: number; vat: number; net: number }>();
  for (const sale of live) {
    const row = byRate.get(sale.vatRate) ?? { gross: 0, vat: 0, net: 0 };
    const s = sign(sale);
    row.gross = roundMoney(row.gross + s * sale.amountDue);
    row.vat = roundMoney(row.vat + s * sale.vatAmount);
    row.net = roundMoney(row.net + s * sale.net);
    byRate.set(sale.vatRate, row);
  }

  const zRange = zReports.length
    ? zReports.length === 1
      ? zLabel(zReports[0])
      : `${zLabel(zReports[0])} עד ${zLabel(zReports[zReports.length - 1])}`
    : "";
  const businessCustomers = receipts.filter((sale) => sale.invoice?.customer?.taxId).length;
  const withAllocation = live.filter((sale) => sale.invoice?.allocationNo).length;
  const taxDocs = live.filter((sale) => sale.invoice).length;

  const summary: XlsxCell[][] = [
    [{ bold: `ייצוא חודשי לרואה החשבון · ${monthLabel(month)}` }],
    ["שם העסק", business.businessName || ""],
    ["בעלים", business.ownerName || ""],
    ["מספר עוסק / ח.פ.", business.taxId || ""],
    ["כתובת", business.address || ""],
    ["טלפון", business.phone || ""],
    ["תקופה", { date: `${month}-01` }, { date: lastDay(month) }],
    ["הופק", { date: dayOf(now.toISOString()) }, timeOf(now.toISOString())],
    ["הופק על ידי", input.preparedBy ?? ""],
    ["מקור", "מסמכי קופת Liitpos: קבלות ותעודות זיכוי, לפי שעון ישראל"],
    [],
    [{ bold: "סיכום החודש" }, { bold: "סכום" }],
    ["מכירות כולל מע״מ", money(figures.gross)],
    ["זיכויים כולל מע״מ", money(-figures.creditTotal)],
    [{ bold: "מחזור נטו כולל מע״מ" }, money(figures.turnover, true)],
    [{ bold: "מע״מ" }, money(figures.vat, true)],
    [{ bold: "מחזור לפני מע״מ" }, money(figures.net, true)],
    ["עיגול מזומן (כלול במחזור)", money(figures.rounding)],
    ["הנחות מבצע (כבר הורדו)", money(promoTotal)],
    ["הנחות ידניות (כבר הורדו)", money(manualTotal)],
    [],
    [{ bold: "מסמכים" }, { bold: "כמות" }, { bold: "מספרים" }],
    ["חשבוניות מס קבלה / קבלות", receipts.length, documentRange(receipts)],
    ["חשבוניות מס זיכוי / תעודות זיכוי", credits.length, documentRange(credits)],
    ["מבוטלות (לא נכללו בסכומים)", voided.length, documentRange(voided)],
    ["דוחות Z שנסגרו בחודש", zReports.length, zRange],
    ...(taxDocs
      ? ([
          ["חשבוניות ללקוח עסקי", businessCustomers, ""],
          ["מסמכים עם מספר הקצאה", withAllocation, ""],
        ] as XlsxCell[][])
      : []),
    [],
    [{ bold: "מע״מ לפי שיעור" }, { bold: "כולל מע״מ" }, { bold: "מע״מ" }, { bold: "לפני מע״מ" }],
    ...[...byRate.entries()]
      .sort(([a], [b]) => a - b)
      .map(([rate, row]) => [`${rate}%`, money(row.gross), money(row.vat), money(row.net)] as XlsxCell[]),
    [],
    [{ bold: "לפי אמצעי תשלום" }, { bold: "מכירות" }, { bold: "זיכויים" }, { bold: "נטו" }],
    ...figures.byMethod.map((row) => [METHOD_LABEL[row.method], money(row.sales), money(-row.refunds), money(row.total)] as XlsxCell[]),
  ];
  const notes: string[] = [];
  if (openShift > 0) notes.push(`${openShift} מסמכים מהחודש עדיין במשמרת פתוחה ולא נסגרו ב-Z. הם כלולים בסכומים.`);
  if (input.cashMoves.length >= 200) notes.push("הקופה שומרת רק את 200 תנועות המזומן האחרונות, אז ייתכן שחסרות תנועות ישנות בגיליון תנועות מזומן.");
  if (taxDocs && taxDocs < live.length) notes.push("חלק מהמסמכים בחודש הם מלפני מעבר הקופה לחשבונית מס קבלה, והם מופיעים במספר הפנימי שלהם.");
  if (byRate.size > 1) notes.push("בחודש הזה יש יותר משיעור מע״מ אחד. הפירוט נמצא בטבלת מע״מ לפי שיעור.");
  if (notes.length) summary.push([], [{ bold: "הערות" }], ...notes.map((note) => [note] as XlsxCell[]));

  // Daily totals.
  const days = new Map<string, Sale[]>();
  for (const sale of docs) {
    const key = dayOf(sale.createdAt);
    days.set(key, [...(days.get(key) ?? []), sale]);
  }
  const zByDay = new Map<string, string[]>();
  for (const report of zReports) {
    const key = dayOf(report.closedAt);
    zByDay.set(key, [...(zByDay.get(key) ?? []), zLabel(report)]);
  }
  const dayKeys = [...new Set([...days.keys(), ...zByDay.keys()])].sort();
  const dailyHeader: XlsxCell[] = ["תאריך", "קבלות", "זיכויים", "מבוטלות", "מכירות כולל מע״מ", "זיכויים כולל מע״מ", "מחזור נטו כולל מע״מ", "מע״מ", "לפני מע״מ", ...methods.map((method) => METHOD_LABEL[method]), "דוחות Z"];
  const dailyRows: XlsxCell[][] = dayKeys.map((day) => {
    const list = days.get(day) ?? [];
    const f = zFigures(list);
    const byMethod = new Map(f.byMethod.map((row) => [row.method, row.total]));
    return [
      { date: day },
      f.salesCount,
      f.creditCount,
      f.voidCount,
      money(f.gross),
      money(-f.creditTotal),
      money(f.turnover),
      money(f.vat),
      money(f.net),
      ...methods.map((method) => money(byMethod.get(method) ?? 0)),
      (zByDay.get(day) ?? []).join(", "),
    ];
  });
  const byMethodTotal = new Map(figures.byMethod.map((row) => [row.method, row.total]));
  dailyRows.push([
    { bold: "סה״כ" },
    figures.salesCount,
    figures.creditCount,
    figures.voidCount,
    money(figures.gross, true),
    money(-figures.creditTotal, true),
    money(figures.turnover, true),
    money(figures.vat, true),
    money(figures.net, true),
    ...methods.map((method) => money(byMethodTotal.get(method) ?? 0, true)),
    "",
  ]);

  // Every document. Credits are negative so a column sum gives the month.
  const docHeader: XlsxCell[] = [
    "תאריך",
    "שעה",
    "סוג מסמך",
    "מספר מסמך",
    "מספר פנימי",
    "סטטוס",
    "זיכוי למסמך",
    "לקוח",
    "ח.פ. / עוסק לקוח",
    "כתובת לקוח",
    "מספר הקצאה",
    "מקור",
    "קופה",
    "קופאי",
    "ערוץ",
    "הנחות",
    "סכום כולל מע״מ",
    "שיעור מע״מ",
    "מע״מ",
    "לפני מע״מ",
    "עיגול",
    ...methods.map((method) => METHOD_LABEL[method]),
    "תשלומים",
    "סכום שבוטל",
    "דוח Z",
  ];
  const docRows: XlsxCell[][] = docs.map((sale) => {
    const s = sign(sale);
    const amounts = methodTotals(sale);
    const counts = !sale.voided;
    const payments = tendersOf(sale).reduce((max, line) => Math.max(max, line.payments ?? 1), 1);
    return [
      { date: dayOf(sale.createdAt) },
      timeOf(sale.createdAt),
      docType(sale),
      documentRef(sale),
      sale.number,
      sale.voided ? "מבוטלת" : "תקינה",
      isCredit(sale) ? (sale.invoice?.creditOfNo ?? (sale.creditOfNumber ? String(sale.creditOfNumber) : "")) : "",
      sale.invoice?.customer?.name ?? "",
      sale.invoice?.customer?.taxId ?? "",
      sale.invoice?.customer?.address ?? "",
      sale.invoice?.allocationNo ?? "",
      originalLabel(sale),
      registerCaption(sale.registerNo, sale.registerName),
      sale.cashierName || "",
      sale.channel === "kiosk" ? "קיוסק" : "קופה",
      counts && discountOf(sale) > EPS ? money(s * discountOf(sale)) : "",
      counts ? money(s * sale.amountDue) : "",
      `${sale.vatRate}%`,
      counts ? money(s * sale.vatAmount) : "",
      counts ? money(s * sale.net) : "",
      counts && Math.abs(sale.rounding ?? 0) > EPS ? money(s * sale.rounding) : "",
      ...methods.map((method) => (counts && amounts.has(method) ? money(s * (amounts.get(method) ?? 0)) : "")),
      payments > 1 ? payments : "",
      sale.voided ? money(sale.amountDue) : "",
      sale.zId ? (zNumber.get(sale.zId) ?? "") : "פתוח",
    ];
  });

  const zHeader: XlsxCell[] = [
    "מספר Z",
    "מספר Z משותף",
    "תאריך סגירה",
    "שעה",
    "קופה",
    "נסגר על ידי",
    "מתאריך",
    "עד תאריך",
    "קבלות",
    "מבוטלות",
    "זיכויים",
    "מכירות כולל מע״מ",
    "זיכויים כולל מע״מ",
    "מחזור נטו כולל מע״מ",
    "מע״מ",
    "לפני מע״מ",
    ...methods.map((method) => METHOD_LABEL[method]),
    "הנחות מבצע",
    "הנחות ידניות",
    "יתרת פתיחה",
    "הכנסות לקופה",
    "הוצאות מהקופה",
    "מזומן צפוי",
    "מזומן שנספר",
    "הפרש",
    "נשאר במגירה",
    "חשבוניות מס קבלה",
    "חשבוניות מס זיכוי",
    "מצטבר מכירות בקופה",
    "מצטבר זיכויים בקופה",
  ];
  const zRows: XlsxCell[][] = zReports.map((report) => {
    const zMethods = new Map(report.byMethod.map((row) => [row.method, row.total]));
    const range = (first?: string, last?: string) => (first ? (first === last || !last ? first : `${first} עד ${last}`) : "");
    return [
      zLabel(report),
      report.number,
      { date: dayOf(report.closedAt) },
      timeOf(report.closedAt),
      registerCaption(report.registerNo, report.registerName),
      report.closedBy || "",
      report.from ? { date: dayOf(report.from) } : "",
      report.to ? { date: dayOf(report.to) } : "",
      report.salesCount,
      report.voidCount,
      report.creditCount ?? 0,
      money(report.grossTurnover ?? report.turnover),
      money(-(report.creditTotal ?? 0)),
      money(report.turnover),
      money(report.vat),
      money(report.net),
      ...methods.map((method) => (zMethods.has(method) ? money(zMethods.get(method) ?? 0) : "")),
      money(report.promoTotal ?? 0),
      money(report.discountTotal ?? 0),
      money(report.openingFloat),
      money(report.paidIn ?? 0),
      money(report.paidOut ?? 0),
      money(report.cashExpected),
      money(report.cashCounted),
      money(report.variance),
      money(report.leftInDrawer),
      range(report.firstDocNo, report.lastDocNo),
      range(report.firstCreditNo, report.lastCreditNo),
      typeof report.grandSales === "number" ? money(report.grandSales) : "",
      typeof report.grandCredits === "number" ? money(report.grandCredits) : "",
    ];
  });

  const cashHeader: XlsxCell[] = ["תאריך", "שעה", "סוג", "סכום", "סיבה", "על ידי", "דוח Z"];
  const cashRows: XlsxCell[][] = cashMoves.map((move) => [
    { date: dayOf(move.at) },
    timeOf(move.at),
    move.direction === "in" ? "הכנסה לקופה" : "הוצאה מהקופה",
    money(move.direction === "in" ? move.amount : -move.amount),
    move.reason || "",
    move.by || "",
    move.zId ? (zNumber.get(move.zId) ?? "") : "פתוח",
  ]);

  const sheets: XlsxSheet[] = [
    { name: "סיכום", rows: summary, widths: [38, 18, 18, 18], rtl: true },
    { name: "לפי יום", rows: [dailyHeader, ...dailyRows], header: true, rtl: true, widths: [12, 8, 8, 9, 16, 16, 18, 12, 14, ...methods.map(() => 12), 12] },
    { name: "מסמכים", rows: [docHeader, ...docRows], header: true, rtl: true, widths: [12, 7, 16, 12, 8, 9, 12, 18, 12, 18, 14, 12, 16, 14, 8, 10, 14, 9, 11, 12, 8, ...methods.map(() => 12), 9, 11, 8] },
    { name: "דוחות Z", rows: [zHeader, ...zRows], header: true, rtl: true, widths: [9, 9, 12, 7, 16, 14, 12, 12, 8, 8, 8, 16, 16, 18, 12, 14, ...methods.map(() => 12), 12, 12, 12, 12, 12, 12, 12, 10, 12, 22, 22, 16, 16] },
    { name: "תנועות מזומן", rows: [cashHeader, ...cashRows], header: true, rtl: true, widths: [12, 7, 14, 12, 30, 14, 8] },
  ];

  return {
    month,
    sheets,
    counts: { receipts: receipts.length, credits: credits.length, voided: voided.length, zReports: zReports.length, openShift },
    turnover: figures.turnover,
    vat: figures.vat,
  };
}

export function accountantFileName(month: string, businessName = ""): string {
  // eslint-disable-next-line no-control-regex
  const safe = businessName.replace(/[\\/:*?"<>|\u0000-\u001F]/g, "").trim().replace(/\s+/g, "-").slice(0, 40);
  return `${safe ? `${safe}-` : ""}liitpos-${month}.xlsx`;
}

export function buildAccountantXlsx(input: AccountantInput): { bytes: Uint8Array; data: AccountantData } {
  const data = buildAccountantData(input);
  return { bytes: buildXlsx(data.sheets, input.now ?? new Date()), data };
}

/** Months that have any sale or Z report, newest first, always with this month and the last one. */
export function exportMonths(sales: Pick<Sale, "createdAt">[], zReports: Pick<ZReport, "closedAt">[], now = Date.now()): string[] {
  const current = jerusalemMonth(now);
  const months = new Set<string>([current, shiftMonth(current, -1)]);
  for (const sale of sales) {
    const month = monthOf(sale.createdAt);
    if (month) months.add(month);
  }
  for (const report of zReports) {
    const month = monthOf(report.closedAt);
    if (month) months.add(month);
  }
  return [...months].sort().reverse();
}

/** The accountant usually wants the month that just ended. */
export function defaultExportMonth(now = Date.now()): string {
  return shiftMonth(jerusalemMonth(now), -1);
}
