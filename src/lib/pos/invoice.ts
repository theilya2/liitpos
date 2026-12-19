import { roundMoney } from "@/lib/pos/money";
import type { InvoiceCustomer, InvoiceType, Sale, SaleInvoice, ZReport } from "@/lib/pos/types";

/**
 * Tax documents (חשבונית מס קבלה, חשבונית מס זיכוי) and Z counters.
 *
 * Every paired register owns its own numbering series. The series is the
 * register number the server gave it when it was paired, and the server keeps
 * that number unique per business, so two registers can never issue the same
 * document number, even when both sell offline.
 *
 * The register keeps the last number it used. It also learns, on every pull,
 * the highest number the cloud has seen for its series, and keeps the larger
 * of the two. A register with no local memory of its series (new install,
 * cleared app data, new phone) issues nothing until that first pull answers,
 * so a reinstall continues the series and never starts again from 1.
 */

/**
 * Allocation number (מספר הקצאה, חשבוניות ישראל) is needed on a tax invoice to a
 * business customer above this amount before VAT. 5,000 ₪ from 1 June 2026,
 * per the Tax Authority's service page. Change here if the law changes.
 */
export const ALLOCATION_THRESHOLD = 5000;

export const INVOICE_TITLE: Record<InvoiceType, string> = {
  "tax-invoice-receipt": "חשבונית מס קבלה",
  "tax-credit-invoice": "חשבונית מס זיכוי",
};

/** Last numbers used by this register's series. */
export type InvoiceSeries = {
  businessId: string;
  registerNo: number;
  /** Last חשבונית מס קבלה number. */
  tax: number;
  /** Last חשבונית מס זיכוי number. */
  credit: number;
  /** Last Z report number. */
  z: number;
  /** Running total of every sale this register ever closed into a Z. Never goes down. */
  grandSales: number;
  /** Running total of every credit this register ever closed into a Z. Never goes down. */
  grandCredits: number;
  /** When the cloud last confirmed the series. Null until the first pull after pairing. */
  confirmedAt: string | null;
};

/** What the server sends back on pull for the calling register. */
export type SeriesFloor = Omit<InvoiceSeries, "confirmedAt">;

export function formatDocNo(series: number, seq: number): string {
  return `${series}-${String(seq).padStart(6, "0")}`;
}

function wholeAtLeast(value: unknown, min = 0): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= min ? Math.floor(number) : min;
}

function money(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? roundMoney(number) : 0;
}

export function readSeriesFloor(value: unknown): SeriesFloor | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const registerNo = Number(raw.registerNo);
  if (!Number.isInteger(registerNo) || registerNo < 1) return null;
  if (typeof raw.businessId !== "string" || !raw.businessId) return null;
  return {
    businessId: raw.businessId,
    registerNo,
    tax: wholeAtLeast(raw.tax),
    credit: wholeAtLeast(raw.credit),
    z: wholeAtLeast(raw.z),
    grandSales: money(raw.grandSales),
    grandCredits: money(raw.grandCredits),
  };
}

/** Keep the larger number of each counter. Counters only move forward. */
export function mergeSeries(local: InvoiceSeries | null, floor: SeriesFloor, confirmedAt: string): InvoiceSeries {
  const same = local && local.businessId === floor.businessId && local.registerNo === floor.registerNo;
  const base = same ? local : null;
  return {
    businessId: floor.businessId,
    registerNo: floor.registerNo,
    tax: Math.max(base?.tax ?? 0, floor.tax),
    credit: Math.max(base?.credit ?? 0, floor.credit),
    z: Math.max(base?.z ?? 0, floor.z),
    grandSales: roundMoney(Math.max(base?.grandSales ?? 0, floor.grandSales)),
    grandCredits: roundMoney(Math.max(base?.grandCredits ?? 0, floor.grandCredits)),
    confirmedAt,
  };
}

/** The highest numbers a register has already used, read from its own documents. */
export function floorFromDocs(businessId: string, registerNo: number, sales: Sale[], zReports: ZReport[]): SeriesFloor {
  const floor: SeriesFloor = { businessId, registerNo, tax: 0, credit: 0, z: 0, grandSales: 0, grandCredits: 0 };
  for (const sale of sales) {
    const invoice = sale.invoice;
    if (!invoice || invoice.series !== registerNo) continue;
    if (invoice.type === "tax-credit-invoice") floor.credit = Math.max(floor.credit, invoice.seq);
    else floor.tax = Math.max(floor.tax, invoice.seq);
  }
  for (const report of zReports) {
    if (report.registerNo !== registerNo || typeof report.zSeq !== "number") continue;
    floor.z = Math.max(floor.z, report.zSeq);
    floor.grandSales = Math.max(floor.grandSales, report.grandSales ?? 0);
    floor.grandCredits = Math.max(floor.grandCredits, report.grandCredits ?? 0);
  }
  return floor;
}

export type SeriesGate =
  | { ok: true; series: InvoiceSeries }
  | { ok: false; reason: "unpaired" | "waiting" };

/** A paired register may issue tax documents once its series is known for that business. */
export function seriesGate(
  series: InvoiceSeries | null,
  stamp: { registerNo: number } | null,
  businessId: string,
): SeriesGate {
  if (!stamp) return { ok: false, reason: "unpaired" };
  if (!series || series.businessId !== businessId || series.registerNo !== stamp.registerNo || !series.confirmedAt) {
    return { ok: false, reason: "waiting" };
  }
  return { ok: true, series };
}

export const SERIES_WAITING_MESSAGE = "הקופה בודקת מול הענן מאיזה מספר חשבונית להמשיך. צריך חיבור לרשת פעם אחת, ואז אפשר למכור גם בלי רשת.";

/** Israeli ID / company / dealer number check digit (9 digits, Luhn-like). */
export function validIsraeliId(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (!digits || digits.length > 9) return false;
  const padded = digits.padStart(9, "0");
  let sum = 0;
  for (let index = 0; index < 9; index += 1) {
    let step = Number(padded[index]) * ((index % 2) + 1);
    if (step > 9) step -= 9;
    sum += step;
  }
  return sum % 10 === 0 && Number(padded) > 0;
}

export function cleanCustomer(value: unknown): InvoiceCustomer | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const text = (input: unknown, max: number) => (typeof input === "string" ? input.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const name = text(raw.name, 60);
  const taxId = text(raw.taxId, 12).replace(/\D/g, "");
  const address = text(raw.address, 80);
  if (!name && !taxId) return null;
  return { name, taxId, address };
}

/** מספר הקצאה is digits only. */
export function cleanAllocationNo(value: unknown): string {
  if (typeof value !== "string") return "";
  const digits = value.replace(/\D/g, "");
  return digits.length >= 4 && digits.length <= 20 ? digits : "";
}

/** Above the threshold, a business customer needs an allocation number to deduct the VAT. */
export function needsAllocation(net: number, customer: InvoiceCustomer | null | undefined): boolean {
  return Boolean(customer?.taxId) && net > ALLOCATION_THRESHOLD;
}

export function makeInvoice(input: {
  type: InvoiceType;
  series: number;
  seq: number;
  customer?: InvoiceCustomer | null;
  allocationNo?: string;
  creditOf?: SaleInvoice | null;
}): SaleInvoice {
  const invoice: SaleInvoice = {
    type: input.type,
    series: input.series,
    seq: input.seq,
    no: formatDocNo(input.series, input.seq),
  };
  const customer = cleanCustomer(input.customer ?? null);
  if (customer) invoice.customer = customer;
  const allocationNo = cleanAllocationNo(input.allocationNo ?? "");
  if (allocationNo) invoice.allocationNo = allocationNo;
  if (input.creditOf) invoice.creditOfNo = input.creditOf.no;
  return invoice;
}

/** "חשבונית מס קבלה 2-000145", or the old label for sales from before tax documents. */
export function documentHeading(sale: Sale): string {
  if (sale.invoice) return `${INVOICE_TITLE[sale.invoice.type]} ${sale.invoice.no}`;
  return sale.kind === "credit" ? `תעודת זיכוי ${sale.number}` : `קבלה ${sale.number}`;
}

/** Short reference other screens can show: the tax document number when there is one. */
export function documentRef(sale: Sale): string {
  return sale.invoice ? sale.invoice.no : String(sale.number);
}

/**
 * Which copy this is. The first copy handed over, printed or sent as a link,
 * is the original. Every later print is a copy. Older sales have no marking.
 */
export function copyMark(sale: Sale, purpose: "print" | "digital" | "screen"): "מקור" | "העתק נאמן למקור" | "" {
  if (!sale.invoice) return "";
  if (purpose === "digital") return sale.originalBy === "print" ? "העתק נאמן למקור" : "מקור";
  if (purpose === "print") return sale.originalBy ? "העתק נאמן למקור" : "מקור";
  return sale.originalBy ? "העתק נאמן למקור" : "מקור";
}

/** First and last document numbers of one type among the sales a Z closes. */
export function docRange(sales: Sale[], type: InvoiceType): { first: string; last: string } | null {
  const issued = sales
    .map((sale) => sale.invoice)
    .filter((invoice): invoice is SaleInvoice => Boolean(invoice) && invoice!.type === type)
    .sort((a, b) => a.seq - b.seq);
  if (!issued.length) return null;
  return { first: issued[0].no, last: issued[issued.length - 1].no };
}
