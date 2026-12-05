import { formatILS, roundMoney } from "@/lib/pos/money";
import type { Branch, DrawerOpen, Sale, ZReport } from "@/lib/pos/types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Local calendar day, "2026-12-05". */
export function dayKey(value: string | number | Date): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function startOfDay(value: number | Date): number {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function stamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/** What a document adds to turnover: credit notes subtract, voided documents add nothing. */
export function signedTotal(sale: Sale): number {
  if (sale.voided) return 0;
  return sale.kind === "credit" ? -sale.amountDue : sale.amountDue;
}

function isSale(sale: Sale): boolean {
  return !sale.voided && sale.kind !== "credit";
}

export function salesBetween(sales: Sale[], from: number, to: number): Sale[] {
  return sales.filter((sale) => {
    const at = stamp(sale.createdAt);
    return at >= from && at < to;
  });
}

export function turnoverOf(sales: Sale[]): number {
  return roundMoney(sales.reduce((sum, sale) => sum + signedTotal(sale), 0));
}

export function changePct(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

export type DaySummary = {
  day: string;
  turnover: number;
  count: number;
  average: number;
  credits: number;
  creditTotal: number;
  voids: number;
  discounts: number;
  kioskCount: number;
  peakHour: number | null;
  top: { name: string; qty: number; total: number }[];
  lastWeek: number;
  vsLastWeek: number | null;
};

export function daySummary(sales: Sale[], day: number): DaySummary {
  const from = startOfDay(day);
  const pool = salesBetween(sales, from, from + DAY_MS);
  const week = salesBetween(sales, from - 7 * DAY_MS, from - 6 * DAY_MS);
  const real = pool.filter(isSale);
  const credits = pool.filter((sale) => !sale.voided && sale.kind === "credit");
  const turnover = turnoverOf(pool);
  const lastWeek = turnoverOf(week);
  const hours = new Map<number, number>();
  const items = new Map<string, { name: string; qty: number; total: number }>();
  for (const sale of real) {
    const hour = new Date(sale.createdAt).getHours();
    hours.set(hour, (hours.get(hour) ?? 0) + sale.amountDue);
    for (const line of sale.lines) {
      const key = line.productId ?? line.name;
      const row = items.get(key) ?? { name: line.name.split(" · ")[0], qty: 0, total: 0 };
      row.qty = roundMoney(row.qty + line.qty);
      row.total = roundMoney(row.total + line.lineTotal);
      items.set(key, row);
    }
  }
  let peakHour: number | null = null;
  for (const [hour, total] of hours)
    if (peakHour === null || total > (hours.get(peakHour) ?? 0)) peakHour = hour;
  return {
    day: dayKey(from),
    turnover,
    count: real.length,
    average: real.length
      ? roundMoney(real.reduce((sum, sale) => sum + sale.amountDue, 0) / real.length)
      : 0,
    credits: credits.length,
    creditTotal: roundMoney(credits.reduce((sum, sale) => sum + sale.amountDue, 0)),
    voids: pool.filter((sale) => sale.voided).length,
    discounts: roundMoney(
      real.reduce((sum, sale) => sum + (sale.discountAmount ?? 0) + (sale.promoAmount ?? 0), 0),
    ),
    kioskCount: real.filter((sale) => sale.channel === "kiosk").length,
    peakHour,
    top: [...items.values()].sort((a, b) => b.total - a.total).slice(0, 3),
    lastWeek,
    vsLastWeek: changePct(turnover, lastWeek),
  };
}

const WEEKDAY = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

/** Plain text that reads well in WhatsApp. */
export function summaryText(summary: DaySummary, businessName: string): string {
  const [year, month, day] = summary.day.split("-").map(Number);
  const weekday = WEEKDAY[new Date(year, month - 1, day).getDay()];
  const lines = [`*${businessName || "העסק"} · סיכום יום ${weekday} ${day}.${month}*`, ""];
  lines.push(`מחזור: ${formatILS(summary.turnover)}`);
  if (summary.vsLastWeek !== null) {
    const sign = summary.vsLastWeek > 0 ? "+" : "";
    lines.push(`לעומת ${weekday} שעבר: ${sign}${summary.vsLastWeek}%`);
  }
  lines.push(`עסקאות: ${summary.count} · ממוצע ${formatILS(summary.average)}`);
  if (summary.kioskCount) lines.push(`מהקיוסק: ${summary.kioskCount}`);
  if (summary.peakHour !== null)
    lines.push(`שעת שיא: ${String(summary.peakHour).padStart(2, "0")}:00`);
  if (summary.top.length) {
    lines.push("", "הכי נמכרים:");
    summary.top.forEach((row, index) => lines.push(`${index + 1}. ${row.name} · ${row.qty} יח׳`));
  }
  const flags = [];
  if (summary.discounts > 0) flags.push(`הנחות ${formatILS(summary.discounts)}`);
  if (summary.credits) flags.push(`זיכויים ${summary.credits} (${formatILS(summary.creditTotal)})`);
  if (summary.voids) flags.push(`ביטולים ${summary.voids}`);
  if (flags.length) lines.push("", flags.join(" · "));
  return lines.join("\n");
}

export function whatsappHref(text: string, phone = ""): string {
  const digits = phone.replace(/\D/g, "").replace(/^00/, "").replace(/^0/, "972");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export type Anomaly = {
  id: string;
  level: "warn" | "info";
  title: string;
  detail: string;
};

export const ANOMALY_LIMITS = {
  zVariance: 20,
  voidRate: 0.1,
  minVoids: 3,
  discountShare: 0.25,
  noSaleOpens: 3,
  bigCredit: 200,
};

/**
 * Things worth a second look over the last `days`: cash short or over at Z,
 * a cashier who voids much more than usual, big manual discounts, large
 * refunds, and the drawer opened with no sale.
 */
export function findAnomalies(input: {
  sales: Sale[];
  drawerOpens: DrawerOpen[];
  zReports: ZReport[];
  now: number;
  days?: number;
}): Anomaly[] {
  const from = input.now - (input.days ?? 7) * DAY_MS;
  const sales = input.sales.filter((sale) => stamp(sale.createdAt) >= from);
  const out: Anomaly[] = [];

  for (const report of input.zReports) {
    if (stamp(report.closedAt) < from) continue;
    if (Math.abs(report.variance) >= ANOMALY_LIMITS.zVariance) {
      out.push({
        id: `z-${report.id}`,
        level: "warn",
        title: `${report.variance < 0 ? "חוסר" : "עודף"} בקופה ב-Z ${report.number}`,
        detail: `${formatILS(Math.abs(report.variance))} · נסגר ע״י ${report.closedBy || "לא ידוע"}`,
      });
    }
  }

  const byCashier = new Map<
    string,
    {
      sales: number;
      voids: number;
      bigDiscounts: number;
      discountTotal: number;
      credits: number;
      creditTotal: number;
    }
  >();
  for (const sale of sales) {
    const name = sale.cashierName || "לא ידוע";
    const row = byCashier.get(name) ?? {
      sales: 0,
      voids: 0,
      bigDiscounts: 0,
      discountTotal: 0,
      credits: 0,
      creditTotal: 0,
    };
    if (sale.voided) row.voids += 1;
    else if (sale.kind === "credit") {
      row.credits += 1;
      row.creditTotal = roundMoney(row.creditTotal + sale.amountDue);
    } else {
      row.sales += 1;
      const before = sale.total + (sale.discountAmount ?? 0);
      if (
        (sale.discountAmount ?? 0) > 0 &&
        before > 0 &&
        sale.discountAmount / before >= ANOMALY_LIMITS.discountShare
      ) {
        row.bigDiscounts += 1;
        row.discountTotal = roundMoney(row.discountTotal + sale.discountAmount);
      }
    }
    byCashier.set(name, row);
  }
  for (const [name, row] of byCashier) {
    const all = row.sales + row.voids;
    if (
      row.voids >= ANOMALY_LIMITS.minVoids &&
      all > 0 &&
      row.voids / all >= ANOMALY_LIMITS.voidRate
    ) {
      out.push({
        id: `void-${name}`,
        level: "warn",
        title: `הרבה ביטולים אצל ${name}`,
        detail: `${row.voids} ביטולים מתוך ${all} עסקאות (${Math.round((row.voids / all) * 100)}%)`,
      });
    }
    if (row.bigDiscounts) {
      out.push({
        id: `disc-${name}`,
        level: row.bigDiscounts >= 3 ? "warn" : "info",
        title: `הנחות גדולות אצל ${name}`,
        detail: `${row.bigDiscounts} עסקאות עם הנחה של ${Math.round(ANOMALY_LIMITS.discountShare * 100)}% ומעלה · ${formatILS(row.discountTotal)}`,
      });
    }
    if (row.credits >= 3 || row.creditTotal >= ANOMALY_LIMITS.bigCredit) {
      out.push({
        id: `credit-${name}`,
        level: row.creditTotal >= ANOMALY_LIMITS.bigCredit ? "warn" : "info",
        title: `זיכויים אצל ${name}`,
        detail: `${row.credits} זיכויים · ${formatILS(row.creditTotal)}`,
      });
    }
  }

  const saleTimes = new Map<string, number[]>();
  for (const sale of input.sales) {
    const list = saleTimes.get(sale.cashierName) ?? [];
    list.push(stamp(sale.createdAt));
    saleTimes.set(sale.cashierName, list);
  }
  const noSale = new Map<string, number>();
  for (const open of input.drawerOpens) {
    const at = stamp(open.at);
    if (at < from) continue;
    const near = (saleTimes.get(open.by) ?? []).some((time) => Math.abs(time - at) <= 2 * 60_000);
    if (!near) noSale.set(open.by, (noSale.get(open.by) ?? 0) + 1);
  }
  for (const [name, count] of noSale) {
    if (count >= ANOMALY_LIMITS.noSaleOpens) {
      out.push({
        id: `drawer-${name}`,
        level: "warn",
        title: `מגירה נפתחה בלי מכירה · ${name || "לא ידוע"}`,
        detail: `${count} פעמים`,
      });
    }
  }

  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "warn" ? -1 : 1));
}

export type BranchRow = {
  id: string;
  name: string;
  turnover: number;
  count: number;
  average: number;
  previous: number;
  change: number | null;
};

/** Turnover per branch for the last `days`, against the `days` before that. */
export function compareBranches(stores: Branch[], now: number, days: number): BranchRow[] {
  const end = startOfDay(now) + DAY_MS;
  const from = end - days * DAY_MS;
  const before = from - days * DAY_MS;
  return stores
    .map((branch) => {
      const pool = salesBetween(branch.sales, from, end);
      const real = pool.filter(isSale);
      const turnover = turnoverOf(pool);
      const previous = turnoverOf(salesBetween(branch.sales, before, from));
      return {
        id: branch.id,
        name: branch.settings.businessName || "סניף",
        turnover,
        count: real.length,
        average: real.length
          ? roundMoney(real.reduce((sum, sale) => sum + sale.amountDue, 0) / real.length)
          : 0,
        previous,
        change: changePct(turnover, previous),
      };
    })
    .sort((a, b) => b.turnover - a.turnover);
}
