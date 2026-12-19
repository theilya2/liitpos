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
  const zNumber = new Map(input.zReports.map((report) => [report.id, report.number]));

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

  const numberRange = (list: { number: number }[]) => {
    if (!list.length) return "";
    const numbers = list.map((item) => item.number).sort((a, b) => a - b);
    return numbers[0] === numbers[numbers.length - 1] ? String(numbers[0]) : `${numbers[0]} עד ${numbers[numbers.length - 1]}`;
  };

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
    ["קבלות", receipts.length, numberRange(receipts)],
    ["תעודות זיכוי", credits.length, numberRange(credits)],
    ["קבלות מבוטלות (לא נכללו בסכומים)", voided.length, numberRange(voided)],
    ["דוחות Z שנסגרו בחודש", zReports.length, numberRange(zReports)],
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
  if (byRate.size > 1) notes.push("בחודש הזה יש יותר משיעור מע״מ אחד. הפירוט נמצא בטבלת מע״מ לפי שיעור.");
  if (notes.length) summary.push([], [{ bold: "הערות" }], ...notes.map((note) => [note] as XlsxCell[]));

  // Daily totals.
  const days = new Map<string, Sale[]>();
  for (const sale of docs) {
    const key = dayOf(sale.createdAt);
    days.set(key, [...(days.get(key) ?? []), sale]);
  }
  const zByDay = new Map<string, number[]>();
  for (const report of zReports) {
    const key = dayOf(report.closedAt);
    zByDay.set(key, [...(zByDay.get(key) ?? []), report.number]);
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
    "מספר",
    "סטטוס",
    "זיכוי לקבלה",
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
      isCredit(sale) ? "תעודת זיכוי" : "קבלה",
      sale.number,
      sale.voided ? "מבוטלת" : "תקינה",
      isCredit(sale) && sale.creditOfNumber ? sale.creditOfNumber : "",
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
  ];
  const zRows: XlsxCell[][] = zReports.map((report) => {
    const zMethods = new Map(report.byMethod.map((row) => [row.method, row.total]));
    return [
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
    { name: "מסמכים", rows: [docHeader, ...docRows], header: true, rtl: true, widths: [12, 7, 12, 8, 9, 10, 16, 14, 8, 10, 14, 9, 11, 12, 8, ...methods.map(() => 12), 9, 11, 8] },
    { name: "דוחות Z", rows: [zHeader, ...zRows], header: true, rtl: true, widths: [8, 12, 7, 16, 14, 12, 12, 8, 8, 8, 16, 16, 18, 12, 14, ...methods.map(() => 12), 12, 12, 12, 12, 12, 12, 12, 10, 12] },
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
