import { useMemo, useState } from "react";
import { deliverZ } from "@/lib/pos/receipt-io";
import { AccountantExport } from "@/components/pos/accountant-export";
import { AttendanceReport } from "@/components/pos/attendance-report";
import { CashSheet } from "@/components/pos/cash-sheet";
import { PageHeader } from "@/components/pos/shell";
import { can } from "@/lib/pos/access";
import { drawerExpected, drawerVariance, openCashMoves, paidIn, paidOut } from "@/lib/pos/cash";
import { discountLinesOf, formatDiscountAmount } from "@/lib/pos/discount-line";
import { formatILS, formatWhen, roundMoney } from "@/lib/pos/money";
import { soldItems, stockRows } from "@/lib/pos/options";
import { registerCaption } from "@/lib/pos/register";
import { currentUser, usePos } from "@/lib/pos/store";
import { selectPunches } from "@/lib/pos/timeclock";
import { isCredit, zFigures } from "@/lib/pos/tender";
import { METHOD_LABEL, type PaymentMethod } from "@/lib/pos/types";

type Range = "shift" | "today" | "week" | "all";

function inRange(iso: string, range: Range): boolean {
  if (range === "all" || range === "shift") return true;
  const time = new Date(iso).getTime();
  const now = new Date();
  if (range === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return time >= start.getTime();
  }
  return time >= now.getTime() - 7 * 24 * 3600_000;
}

const RANGES: { id: Range; label: string }[] = [
  { id: "shift", label: "משמרת" },
  { id: "today", label: "היום" },
  { id: "week", label: "7 ימים" },
  { id: "all", label: "הכל" },
];

export function ReportsPage() {
  const sales = usePos((state) => state.sales);
  const products = usePos((state) => state.products);
  const openingFloat = usePos((state) => state.settings.openingFloat);
  const zReports = usePos((state) => state.zReports);
  const drawerOpens = usePos((state) => state.drawerOpens);
  const cashMoves = usePos((state) => state.cashMoves);
  const [cashOpen, setCashOpen] = useState(false);
  const user = usePos(currentUser);
  const punches = usePos((state) => selectPunches(state.punches));
  const staff = usePos((state) => state.staff);
  const correctPunch = usePos((state) => state.correctPunch);
  const addPunch = usePos((state) => state.addPunch);
  const voidPunch = usePos((state) => state.voidPunch);
  const closeZ = usePos((state) => state.closeZ);
  const queueZPrint = usePos((state) => state.queueZPrint);
  const registerNo = usePos((state) => state.registerNo);
  const [range, setRange] = useState<Range>("shift");
  const [registerFilter, setRegisterFilter] = useState<number | "all">(registerNo ?? "all");
  const [counted, setCounted] = useState("");
  const [left, setLeft] = useState("");
  const [zError, setZError] = useState("");

  const registerChoices = useMemo(() => {
    const numbers = new Set<number>();
    for (const sale of sales) {
      if (typeof sale.registerNo === "number") numbers.add(sale.registerNo);
    }
    for (const report of zReports) {
      if (typeof report.registerNo === "number") numbers.add(report.registerNo);
    }
    return [...numbers].sort((a, b) => a - b);
  }, [sales, zReports]);
  const pool = useMemo(
    () =>
      sales.filter((sale) => {
        if (registerFilter !== "all" && sale.registerNo !== registerFilter) return false;
        return range === "shift" ? !sale.zId : inRange(sale.createdAt, range);
      }),
    [sales, range, registerFilter],
  );
  const figures = useMemo(() => zFigures(pool), [pool]);
  const liveSales = pool.filter((sale) => !sale.voided && !isCredit(sale));
  const promoGiven = roundMoney(liveSales.reduce((sum, sale) => sum + (sale.promoAmount ?? 0), 0));
  const manualDiscounts = discountLinesOf(liveSales);
  const kioskCount = liveSales.filter((sale) => sale.channel === "kiosk").length;
  const kioskTurnover = roundMoney(liveSales.filter((sale) => sale.channel === "kiosk").reduce((sum, sale) => sum + sale.amountDue, 0));
  const maxMethod = Math.max(...figures.byMethod.map((row) => Math.abs(row.total)), 1);

  const hours = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const sale of pool) {
      if (sale.voided) continue;
      const date = new Date(sale.createdAt);
      const key = `${String(date.getHours()).padStart(2, "0")}:00`;
      const signed = isCredit(sale) ? -sale.amountDue : sale.amountDue;
      buckets.set(key, roundMoney((buckets.get(key) ?? 0) + signed));
    }
    return [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([hour, total]) => ({ hour, total: Math.max(0, total) }));
  }, [pool]);
  const maxHour = Math.max(...hours.map((row) => row.total), 1);
  const shortages = stockRows(products).filter((row) => row.stock <= row.lowStock);
  const sold = useMemo(() => soldItems(pool), [pool]);
  const mayClose = !!user && can(user.role, "z");
  const manager = user?.role === "manager";
  const moves = openCashMoves(cashMoves ?? []);
  const expected = drawerExpected(openingFloat, figures.cashTaken, cashMoves ?? []);
  const countedValue = Number(counted.replace(",", "."));
  const revealExpected = manager && Number.isFinite(countedValue) && counted.trim() !== "";

  function submitZ() {
    const cashCounted = Number(counted.replace(",", "."));
    const leftInDrawer = Number((left || counted).replace(",", "."));
    if (!Number.isFinite(cashCounted) || cashCounted < 0) {
      setZError("צריך ספירת מזומן.");
      return;
    }
    const report = closeZ(cashCounted, Number.isFinite(leftInDrawer) ? leftInDrawer : cashCounted);
    if (!report) {
      setZError("אין מכירות פתוחות במשמרת.");
      return;
    }
    setCounted("");
    setLeft("");
    setZError("");
    void deliverZ(report).then((printed) => {
      if (!printed) requestAnimationFrame(() => window.print());
    });
  }

  return (
    <div className="scroll-pane page-sheet min-h-0 flex-1">
      <PageHeader title="דוח קופה" subtitle="משמרת פתוחה, סוף יום ודוח Z. זה דוח ניהול, לא דוח מס." />
      <div className="space-y-3 px-3 pb-6">
        {registerChoices.length > 0 ? (
          <div className="flex gap-2 overflow-x-auto">
            <button type="button" onClick={() => setRegisterFilter("all")} className={`h-12 shrink-0 rounded-full px-4 text-sm ${registerFilter === "all" ? "bg-pine font-semibold text-pine-ink" : "bg-surface ring-1 ring-line"}`}>
              כל הקופות
            </button>
            {registerChoices.map((number) => (
              <button key={number} type="button" onClick={() => setRegisterFilter(number)} className={`h-12 shrink-0 rounded-full px-4 text-sm ${registerFilter === number ? "bg-pine font-semibold text-pine-ink" : "bg-surface ring-1 ring-line"}`}>
                {registerCaption(number)}
              </button>
            ))}
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {RANGES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRange(item.id)}
              className={`h-12 whitespace-nowrap rounded-full px-2 text-sm ${range === item.id ? "bg-pine font-semibold text-pine-ink" : "bg-surface ring-1 ring-line"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <section className="grid grid-cols-2 gap-2">
          <Stat label="עסקאות" value={String(figures.salesCount)} />
          <Stat label="מחזור נטו" value={formatILS(figures.turnover)} accent />
          <Stat label="לפני מע״מ" value={formatILS(figures.net)} />
          <Stat label="זיכויים" value={String(figures.creditCount)} />
        </section>
        {promoGiven > 0 ? (
          <p className="text-sm text-muted">הנחות מבצע בטווח: {formatILS(promoGiven)}. המחזור למעלה כבר אחרי המבצעים.</p>
        ) : null}
        {manualDiscounts.length ? (
          <p className="text-sm text-muted">
            הנחות ידניות: {manualDiscounts.map((line) => `${line.name} ${formatDiscountAmount(line.amount)}`).join(" · ")}
          </p>
        ) : null}
        {kioskCount > 0 ? (
          <p className="text-sm text-muted">
            מהקיוסק: {kioskCount} הזמנות · {formatILS(kioskTurnover)}. הן כלולות במחזור וב-Z.
          </p>
        ) : null}
        {range === "shift" || range === "today" ? (
          <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
            <h2 className="text-base font-semibold">{range === "shift" ? "מגירה במשמרת" : "מגירת מזומן"}</h2>
            <Row label="יתרת פתיחה" value={formatILS(openingFloat)} />
            <Row label="מזומן נטו" value={formatILS(figures.cashTaken)} />
            {figures.cashRefunds > 0 ? <Row label="החזר מזומן" value={formatILS(figures.cashRefunds)} /> : null}
            {paidIn(cashMoves ?? []) > 0 ? <Row label="הכנסות לקופה" value={formatILS(paidIn(cashMoves ?? []))} /> : null}
            {paidOut(cashMoves ?? []) > 0 ? <Row label="הוצאות מהקופה" value={formatILS(paidOut(cashMoves ?? []))} /> : null}
            {range === "shift" ? <Row label="פתיחות מגירה" value={String(drawerOpens.length)} /> : null}
            <p className="mt-2 text-xs text-pretty text-muted">סופרים את המגירה לפני שרואים את הצפוי. הצפוי גלוי למנהל בלבד.</p>
            {moves.length ? (
              <ul className="mt-3 space-y-2">
                {moves.slice(0, 8).map((move) => (
                  <li key={move.id} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 break-words">{move.direction === "in" ? "הכנסה" : "הוצאה"} · {move.reason} · {move.by}</span>
                    <span className="shrink-0 tabular-nums">{move.direction === "in" ? "+" : "−"}{formatILS(move.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <button type="button" onClick={() => setCashOpen(true)} className="mt-3 min-h-12 w-full rounded-xl bg-paper text-sm font-medium ring-1 ring-line">
              הכנסה / הוצאה
            </button>
          </section>
        ) : null}
        {range === "shift" && mayClose ? (
          <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
            <h2 className="text-base font-semibold">סגירת משמרת · דוח Z</h2>
            <p className="mt-1 text-sm text-pretty text-muted">קודם סופרים. הצפוי וההפרש נשמרים בדוח. מנהל רואה את הצפוי אחרי שהספירה הוקלדה.</p>
            <label className="mt-3 block">
              <span className="mb-1 block text-sm text-muted">מזומן שנספר</span>
              <input value={counted} onChange={(event) => setCounted(event.target.value)} inputMode="decimal" dir="ltr" className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line tabular-nums" />
            </label>
            <label className="mt-3 block">
              <span className="mb-1 block text-sm text-muted">נשאר במגירה למשמרת הבאה</span>
              <input value={left} onChange={(event) => setLeft(event.target.value)} inputMode="decimal" dir="ltr" placeholder={counted || "כמו הספירה"} className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line tabular-nums" />
            </label>
            {revealExpected ? (
              <div className="mt-3 space-y-1">
                <Row label="צפוי במגירה" value={formatILS(expected)} strong />
                <Row label="הפרש" value={formatILS(drawerVariance(countedValue, expected))} />
              </div>
            ) : null}
            {zError ? <p className="mt-2 text-sm text-copper">{zError}</p> : null}
            <button type="button" onClick={submitZ} disabled={figures.salesCount + figures.creditCount === 0} className="mt-3 h-12 w-full rounded-2xl bg-pine font-semibold text-pine-ink disabled:opacity-40">
              סגירה והדפסת Z
            </button>
          </section>
        ) : null}
        {figures.rounding !== 0 ? (
          <p className="text-sm text-muted">עיגול מזומן מצטבר בטווח: {formatILS(figures.rounding)}</p>
        ) : null}
        {figures.voidCount > 0 ? <p className="text-sm text-muted">{figures.voidCount} קבלות מבוטלות לא נכללות.</p> : null}
        {figures.creditTotal > 0 ? <p className="text-sm text-muted">זיכויים בטווח: {formatILS(figures.creditTotal)}. המחזור למעלה כבר אחרי הניכוי.</p> : null}
        <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
          <h2 className="text-base font-semibold">לפי שעה</h2>
          {hours.length === 0 ? (
            <p className="py-6 text-sm text-muted">אין מכירות בטווח הזה.</p>
          ) : (
            <div className="mt-4 flex h-40 items-end gap-2" dir="ltr">
              {hours.map((row) => (
                <div key={row.hour} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1">
                  <div className="rounded-t-lg bg-pine" style={{ height: `${Math.max(8, (row.total / maxHour) * 100)}%` }} />
                  <span className="text-center text-xs text-muted tabular-nums">{row.hour.slice(0, 2)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
          <h2 className="text-base font-semibold">לפי אמצעי תשלום</h2>
          {figures.byMethod.length === 0 ? (
            <p className="py-6 text-sm text-muted">אין תנועות.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {figures.byMethod.map((row) => (
                <li key={row.method}>
                  <div className="mb-1 flex items-baseline justify-between text-sm">
                    <span>
                      {METHOD_LABEL[row.method as PaymentMethod]}
                      {row.refunds > 0 ? ` · זיכוי ${formatILS(row.refunds)}` : ""}
                    </span>
                    <span className="font-semibold tabular-nums">{formatILS(row.total)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-pine-soft">
                    <div className="h-full rounded-full bg-pine" style={{ width: `${(row.total / maxMethod) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
          <h2 className="text-base font-semibold">נמכר</h2>
          {sold.length === 0 ? (
            <p className="py-4 text-sm text-muted">אין שורות בטווח הזה.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {sold.slice(0, 12).map((row) => (
                <li key={row.key} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words">{row.name}</span>
                  <span className="shrink-0 tabular-nums">{row.qty} · {formatILS(row.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
          <h2 className="text-base font-semibold">חוסרים במלאי</h2>
          {shortages.length === 0 ? (
            <p className="py-4 text-sm text-muted">אין פריטים מתחת לסף.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {shortages.slice(0, 8).map((row) => (
                <li key={row.key} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{row.name}</span>
                  <span className="shrink-0 font-medium text-copper tabular-nums">{row.stock}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {manager ? <AccountantExport /> : null}
        <AttendanceReport
          punches={punches}
          staff={staff}
          canEdit={Boolean(user && can(user.role, "manage"))}
          onCorrect={(id, atIso, why) => correctPunch(id, atIso, why)}
          onAdd={(staffId, kind, atIso, why) => addPunch(staffId, kind, atIso, why)}
          onVoid={(id, why) => voidPunch(id, why)}
        />
        <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
          <h2 className="text-base font-semibold">דוחות Z</h2>
          {zReports.length === 0 ? (
            <p className="py-4 text-sm text-muted">עדיין לא נסגרה משמרת.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {zReports
                .filter((report) => registerFilter === "all" || report.registerNo === registerFilter)
                .slice(0, 8)
                .map((report) => (
                <li key={report.id} className="flex items-center justify-between gap-3 rounded-xl bg-paper px-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">Z {report.registerNo && typeof report.zSeq === "number" ? `${report.registerNo}-${report.zSeq}` : report.number}{report.registerNo ? ` · ${registerCaption(report.registerNo, report.registerName)}` : ""}</span>
                    <span className="text-xs text-muted">{formatWhen(report.closedAt)} · {report.closedBy}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      queueZPrint(report);
                      void deliverZ(report).then((printed) => {
                        if (!printed) requestAnimationFrame(() => window.print());
                      });
                    }}
                    className="h-12 shrink-0 rounded-xl bg-surface px-3 text-sm ring-1 ring-line"
                  >
                    הדפסה
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {cashOpen ? <CashSheet onClose={() => setCashOpen(false)} /> : null}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface p-4 ring-1 ring-line">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 break-words text-xl font-semibold tabular-nums ${accent ? "text-copper" : ""}`}>{value}</p>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`mt-2 flex items-baseline justify-between gap-3 ${strong ? "text-base font-semibold" : "text-sm"}`}>
      <span className={strong ? "" : "text-muted"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
