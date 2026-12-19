import { formatILS, roundMoney } from "@/lib/pos/money";
import type { Product, Sale } from "@/lib/pos/types";

/**
 * Answers everyday questions about sales, typed in plain Hebrew, from the
 * data on this register. No outside service: a small set of patterns for
 * periods ("היום", "שישי שעבר", "החודש") and measures ("כמה מכרתי",
 * "הכי נמכר", "כמה לאטה"). Unknown questions get the list of what works.
 */

export type Period = { label: string; from: number; to: number };

const WEEKDAYS: [RegExp, number, string][] = [
  [/ראשון/, 0, "ראשון"],
  [/שני(?!ם)/, 1, "שני"],
  [/שלישי/, 2, "שלישי"],
  [/רביעי/, 3, "רביעי"],
  [/חמישי/, 4, "חמישי"],
  [/שישי/, 5, "שישי"],
  [/שבת/, 6, "שבת"],
];

function midnight(value: number): Date {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function shift(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function span(label: string, from: Date, to: Date): Period {
  return { label, from: from.getTime(), to: to.getTime() };
}

/** Finds a period in a piece of text. `now` decides what "today" is. */
export function periodOf(text: string, now: number): Period | null {
  const today = midnight(now);
  const tomorrow = shift(today, 1);
  if (/שלשום/.test(text)) return span("שלשום", shift(today, -2), shift(today, -1));
  if (/אתמול/.test(text)) return span("אתמול", shift(today, -1), today);
  if (/היום/.test(text)) return span("היום", today, tomorrow);
  const weekStart = shift(today, -today.getDay());
  if (/(שבוע שעבר|בשבוע הקודם|השבוע הקודם)/.test(text))
    return span("בשבוע שעבר", shift(weekStart, -7), weekStart);
  if (/השבוע/.test(text)) return span("השבוע", weekStart, tomorrow);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  if (/(חודש שעבר|בחודש הקודם|החודש הקודם)/.test(text))
    return span("בחודש שעבר", new Date(today.getFullYear(), today.getMonth() - 1, 1), monthStart);
  if (/החודש/.test(text)) return span("החודש", monthStart, tomorrow);
  const lastDays = text.match(/(\d+)\s*ימים/);
  if (lastDays) {
    const n = Math.min(365, Math.max(1, Number(lastDays[1])));
    return span(`ב-${n} הימים האחרונים`, shift(today, -n + 1), tomorrow);
  }
  if (/(שבוע האחרון|בשבוע האחרון)/.test(text))
    return span("ב-7 הימים האחרונים", shift(today, -6), tomorrow);
  for (const [pattern, weekday, name] of WEEKDAYS) {
    if (!pattern.test(text)) continue;
    let back = (today.getDay() - weekday + 7) % 7;
    if (back === 0 || /שעבר|הקודם/.test(text)) back = back === 0 ? 7 : back;
    const day = shift(today, -back);
    return span(`ביום ${name} ${day.getDate()}.${day.getMonth() + 1}`, day, shift(day, 1));
  }
  return null;
}

function stamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

type Figures = {
  turnover: number;
  count: number;
  average: number;
  kiosk: number;
  credits: number;
  voids: number;
};

function figures(sales: Sale[], period: Period): Figures {
  const pool = sales.filter(
    (sale) => stamp(sale.createdAt) >= period.from && stamp(sale.createdAt) < period.to,
  );
  const real = pool.filter((sale) => !sale.voided && sale.kind !== "credit");
  const credits = pool.filter((sale) => !sale.voided && sale.kind === "credit");
  const turnover = roundMoney(
    real.reduce((sum, sale) => sum + sale.amountDue, 0) -
      credits.reduce((sum, sale) => sum + sale.amountDue, 0),
  );
  return {
    turnover,
    count: real.length,
    average: real.length
      ? roundMoney(real.reduce((sum, sale) => sum + sale.amountDue, 0) / real.length)
      : 0,
    kiosk: real.filter((sale) => sale.channel === "kiosk").length,
    credits: credits.length,
    voids: pool.filter((sale) => sale.voided).length,
  };
}

function itemsIn(
  sales: Sale[],
  period: Period,
): Map<string, { name: string; qty: number; total: number }> {
  const out = new Map<string, { name: string; qty: number; total: number }>();
  for (const sale of sales) {
    if (sale.voided || stamp(sale.createdAt) < period.from || stamp(sale.createdAt) >= period.to)
      continue;
    const sign = sale.kind === "credit" ? -1 : 1;
    for (const line of sale.lines) {
      const key = line.productId ?? line.name;
      const row = out.get(key) ?? { name: line.name.split(" · ")[0], qty: 0, total: 0 };
      row.qty = roundMoney(row.qty + sign * line.qty);
      row.total = roundMoney(row.total + sign * line.lineTotal);
      out.set(key, row);
    }
  }
  return out;
}

function findProduct(text: string, products: Product[]): Product | null {
  let best: Product | null = null;
  for (const product of products) {
    const name = product.name.trim();
    if (name.length < 2) continue;
    if (text.includes(name) && (!best || name.length > best.name.length)) best = product;
  }
  return best;
}

function pct(now: number, before: number): string {
  if (before <= 0) return "";
  const value = Math.round(((now - before) / before) * 100);
  return ` (${value > 0 ? "+" : ""}${value}%)`;
}

export const ASK_EXAMPLES = [
  "כמה מכרתי היום?",
  "היום לעומת שישי שעבר",
  "מה הכי נמכר השבוע?",
  "כמה עסקאות היו אתמול?",
  "מה שעת השיא החודש?",
  "ממוצע לעסקה ב-30 ימים",
];

export function answer(question: string, sales: Sale[], products: Product[], now: number): string {
  const text = question
    .replace(/[?!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  const [left, right] = text.split(/\s(?:לעומת|מול|בהשוואה ל|ביחס ל)\s?/);
  const period = periodOf(left, now) ?? periodOf(text, now) ?? periodOf("היום", now)!;
  const versus = right ? periodOf(right, now) : null;
  const product = findProduct(text, products);

  if (product) {
    const row = itemsIn(sales, period).get(product.id);
    const qty = row?.qty ?? 0;
    let out = `${period.label} נמכרו ${qty} × ${product.name}${row ? ` בסך ${formatILS(row.total)}` : ""}.`;
    if (versus) {
      const before = itemsIn(sales, versus).get(product.id)?.qty ?? 0;
      out += ` ${versus.label}: ${before}${pct(qty, before)}.`;
    }
    return out;
  }

  const now_ = figures(sales, period);
  if (/(הכי נמכר|מוביל|פופולרי|נמכרים)/.test(text)) {
    const top = [...itemsIn(sales, period).values()]
      .filter((row) => row.qty > 0)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);
    if (!top.length) return `${period.label} עוד לא נמכר כלום.`;
    return `הכי נמכרים ${period.label}:\n${top.map((row, index) => `${index + 1}. ${row.name} · ${row.qty} יח׳ · ${formatILS(row.total)}`).join("\n")}`;
  }
  if (/(שעת ה?שיא|באיזו שעה|עמוס|שעה הכי)/.test(text)) {
    const hours = new Map<number, number>();
    for (const sale of sales) {
      if (
        sale.voided ||
        sale.kind === "credit" ||
        stamp(sale.createdAt) < period.from ||
        stamp(sale.createdAt) >= period.to
      )
        continue;
      const hour = new Date(sale.createdAt).getHours();
      hours.set(hour, (hours.get(hour) ?? 0) + 1);
    }
    const best = [...hours.entries()].sort((a, b) => b[1] - a[1])[0];
    return best
      ? `שעת השיא ${period.label}: ${String(best[0]).padStart(2, "0")}:00, עם ${best[1]} עסקאות.`
      : `${period.label} אין עדיין עסקאות.`;
  }
  if (/ממוצע/.test(text)) {
    let out = `הממוצע לעסקה ${period.label}: ${formatILS(now_.average)} (${now_.count} עסקאות).`;
    if (versus)
      out += ` ${versus.label}: ${formatILS(figures(sales, versus).average)}${pct(now_.average, figures(sales, versus).average)}.`;
    return out;
  }
  if (/(קיוסק)/.test(text))
    return `${period.label} היו ${now_.kiosk} הזמנות מהקיוסק מתוך ${now_.count}.`;
  if (/(זיכוי|החזר)/.test(text)) return `${period.label} היו ${now_.credits} זיכויים.`;
  if (/ביטול/.test(text)) return `${period.label} בוטלו ${now_.voids} קבלות.`;
  if (/(עסקאות|קבלות|לקוחות|הזמנות)/.test(text) && !/(מכרתי|מחזור|הכנס)/.test(text)) {
    let out = `${period.label} היו ${now_.count} עסקאות.`;
    if (versus) {
      const before = figures(sales, versus).count;
      out += ` ${versus.label}: ${before}${pct(now_.count, before)}.`;
    }
    return out;
  }
  if (/(כמה|מכרתי|מכרנו|מחזור|הכנס|פדיון|לעומת|מול)/.test(text) || periodOf(text, now)) {
    let out = `${period.label}: מחזור ${formatILS(now_.turnover)} ב-${now_.count} עסקאות.`;
    if (versus) {
      const before = figures(sales, versus);
      out += `\n${versus.label}: ${formatILS(before.turnover)} ב-${before.count} עסקאות${pct(now_.turnover, before.turnover)}.`;
    }
    return out;
  }
  return `לא הבנתי את השאלה. אפשר לשאול למשל:\n${ASK_EXAMPLES.map((item) => `• ${item}`).join("\n")}`;
}
