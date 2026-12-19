import { formatDiscountAmount } from "@/lib/pos/discount-line";
import { formatDay, formatILS } from "@/lib/pos/money";
import { currentUser, usePos } from "@/lib/pos/store";
import { registerCaption } from "@/lib/pos/register";
import { METHOD_LABEL, type ZReport } from "@/lib/pos/types";

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? "text-lg font-semibold" : "text-sm"}`}>
      <span className={strong ? "" : "text-muted"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export function ZReportView({ report }: { report: ZReport }) {
  const user = usePos(currentUser);
  const showExpected = user?.role === "manager";
  return (
    <article className="receipt-sheet mx-auto w-full max-w-sm bg-surface px-5 py-6 text-ink">
      <header className="text-center">
        <p className="text-sm text-muted">דוח Z</p>
        <h2 className="text-xl font-semibold">{report.storeName}</h2>
        <p className="mt-1 text-sm font-semibold">מספר {report.registerNo && typeof report.zSeq === "number" ? `${report.registerNo}-${report.zSeq}` : report.number}</p>
        {report.registerNo ? <p className="text-sm font-semibold">{registerCaption(report.registerNo, report.registerName)}</p> : null}
        <p className="text-sm text-muted">{formatDay(report.closedAt)}</p>
        <p className="text-sm text-muted">נסגר על ידי {report.closedBy || "—"}</p>
      </header>
      <div className="my-4 border-t border-dashed border-line" />
      <div className="space-y-1">
        <Row label="עסקאות" value={String(report.salesCount)} />
        <Row label="ביטולים" value={String(report.voidCount)} />
        {typeof report.creditCount === "number" ? <Row label="תעודות זיכוי" value={String(report.creditCount)} /> : null}
        {typeof report.grossTurnover === "number" ? <Row label="מחזור מכירות" value={formatILS(report.grossTurnover)} /> : null}
        {typeof report.creditTotal === "number" && report.creditTotal > 0 ? <Row label="זיכויים" value={formatILS(report.creditTotal)} /> : null}
        <Row label={typeof report.creditCount === "number" ? "מחזור נטו" : "מחזור"} value={formatILS(report.turnover)} strong />
        {(report.promoLines ?? []).map((line) => (
          <Row key={line.name} label={`מבצע · ${line.name}`} value={formatILS(line.amount)} />
        ))}
        {typeof report.promoTotal === "number" && report.promoTotal > 0 && !(report.promoLines ?? []).length ? <Row label="מבצעים" value={formatILS(report.promoTotal)} /> : null}
        {typeof report.promoTotal === "number" && (report.promoLines ?? []).length > 1 ? <Row label="סה״כ מבצעים" value={formatILS(report.promoTotal)} /> : null}
        {(report.discountLines ?? []).map((line) => (
          <Row key={line.name} label={line.name} value={formatDiscountAmount(line.amount)} />
        ))}
        {typeof report.discountTotal === "number" && report.discountTotal > 0 && !(report.discountLines ?? []).length ? <Row label="הנחות" value={formatDiscountAmount(report.discountTotal)} /> : null}
        {(report.discountLines ?? []).length > 1 ? <Row label="סה״כ הנחות" value={formatDiscountAmount(report.discountTotal ?? 0)} /> : null}
        <Row label="מע״מ" value={formatILS(report.vat)} />
        <Row label="לפני מע״מ" value={formatILS(report.net)} />
      </div>
      {report.firstDocNo || report.firstCreditNo || typeof report.grandSales === "number" ? (
        <>
          <div className="my-4 border-t border-dashed border-line" />
          <div className="space-y-1">
            {report.firstDocNo ? <Row label="חשבוניות מס קבלה" value={`${report.firstDocNo} עד ${report.lastDocNo ?? report.firstDocNo}`} /> : null}
            {report.firstCreditNo ? <Row label="חשבוניות מס זיכוי" value={`${report.firstCreditNo} עד ${report.lastCreditNo ?? report.firstCreditNo}`} /> : null}
            {typeof report.grandSales === "number" ? <Row label="מונה מצטבר · מכירות" value={formatILS(report.grandSales)} /> : null}
            {typeof report.grandCredits === "number" ? <Row label="מונה מצטבר · זיכויים" value={formatILS(report.grandCredits)} /> : null}
          </div>
        </>
      ) : null}
      <div className="my-4 border-t border-dashed border-line" />
      <div className="space-y-1">
        {report.byMethod.map((row) => (
          <div key={row.method} className="space-y-1">
            <Row label={METHOD_LABEL[row.method]} value={formatILS(row.total)} />
            {row.refunds ? <Row label={`${METHOD_LABEL[row.method]} · זיכוי`} value={formatILS(row.refunds)} /> : null}
          </div>
        ))}
      </div>
      <div className="my-4 border-t border-dashed border-line" />
      <div className="space-y-1">
        <Row label="יתרת פתיחה" value={formatILS(report.openingFloat)} />
        <Row label="מזומן נטו" value={formatILS(report.cashTaken)} />
        {report.cashRefunds ? <Row label="החזר מזומן" value={formatILS(report.cashRefunds)} /> : null}
        {report.paidIn ? <Row label="הכנסות לקופה" value={formatILS(report.paidIn)} /> : null}
        {report.paidOut ? <Row label="הוצאות מהקופה" value={formatILS(report.paidOut)} /> : null}
        {showExpected ? <Row label="צפוי במגירה" value={formatILS(report.cashExpected)} /> : null}
        <Row label="נספר בפועל" value={formatILS(report.cashCounted)} />
        <Row label="הפרש" value={formatILS(report.variance)} strong />
        <Row label="נשאר למחר" value={formatILS(report.leftInDrawer)} />
        <Row label="פתיחות מגירה" value={String(report.drawerOpens)} />
      </div>
      <p className="mt-4 text-center text-xs text-muted">מ-{formatDay(report.from)} עד {formatDay(report.to)}. הדוח סוגר את המשמרת.</p>
    </article>
  );
}
