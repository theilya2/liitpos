import { useMemo, useState } from "react";
import { accountantFileName, buildAccountantData, buildAccountantXlsx, defaultExportMonth, exportMonths } from "@/lib/pos/accountant-export";
import { shareOrDownloadFile } from "@/lib/pos/file-share";
import { formatILS } from "@/lib/pos/money";
import { currentUser, usePos } from "@/lib/pos/store";
import { monthLabel } from "@/lib/pos/timeclock";
import { XLSX_MIME } from "@/lib/pos/xlsx";

/** Back-office card: pick a month and get one Excel file for the accountant. */
export function AccountantExport() {
  const sales = usePos((state) => state.sales);
  const zReports = usePos((state) => state.zReports);
  const cashMoves = usePos((state) => state.cashMoves);
  const settings = usePos((state) => state.settings);
  const user = usePos(currentUser);
  const months = useMemo(() => exportMonths(sales, zReports), [sales, zReports]);
  const [month, setMonth] = useState(() => defaultExportMonth());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const input = useMemo(
    () => ({
      month,
      business: settings,
      vatRate: settings.vatRate,
      sales,
      zReports,
      cashMoves: cashMoves ?? [],
      preparedBy: user?.name ?? "",
    }),
    [month, settings, sales, zReports, cashMoves, user?.name],
  );
  const preview = useMemo(() => buildAccountantData(input), [input]);
  const empty = preview.counts.receipts + preview.counts.credits + preview.counts.voided + preview.counts.zReports === 0;

  async function exportFile() {
    setBusy(true);
    setMessage("");
    try {
      const { bytes } = buildAccountantXlsx({ ...input, now: new Date() });
      const name = accountantFileName(month, settings.businessName);
      const result = await shareOrDownloadFile(bytes, name, XLSX_MIME, `דוח חודשי ${monthLabel(month)}`);
      setMessage(result === "cancelled" ? "בוטל" : result === "shared" ? "הקובץ מוכן לשליחה" : "הקובץ ירד למחשב");
    } catch {
      setMessage("לא הצלחנו ליצור את הקובץ. נסו שוב.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
      <h2 className="text-base font-semibold">ייצוא חודשי לרואה החשבון</h2>
      <p className="mt-1 text-sm text-pretty text-muted">קובץ Excel אחד: סיכום ומע״מ, לפי יום, כל הקבלות והזיכויים, דוחות Z ותנועות מזומן.</p>
      <label className="mt-3 block">
        <span className="mb-1 block text-sm text-muted">חודש</span>
        <select value={month} onChange={(event) => setMonth(event.target.value)} className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line">
          {months.map((item) => (
            <option key={item} value={item}>
              {monthLabel(item)}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <p className="rounded-xl bg-paper px-3 py-2">
          <span className="block text-muted">מחזור נטו</span>
          <span className="font-semibold tabular-nums">{formatILS(preview.turnover)}</span>
        </p>
        <p className="rounded-xl bg-paper px-3 py-2">
          <span className="block text-muted">מע״מ</span>
          <span className="font-semibold tabular-nums">{formatILS(preview.vat)}</span>
        </p>
      </div>
      <p className="mt-2 text-sm text-muted tabular-nums">
        {preview.counts.receipts} קבלות · {preview.counts.credits} זיכויים · {preview.counts.zReports} דוחות Z
      </p>
      {preview.counts.openShift > 0 ? (
        <p className="mt-1 text-sm text-copper">{preview.counts.openShift} מסמכים עוד לא נסגרו ב-Z. כדאי לסגור משמרת לפני השליחה.</p>
      ) : null}
      <button
        type="button"
        onClick={exportFile}
        disabled={busy || empty}
        className="mt-3 h-12 w-full rounded-2xl bg-pine font-semibold text-pine-ink disabled:opacity-40"
      >
        {busy ? "מכין קובץ…" : "הורדת קובץ Excel"}
      </button>
      {empty ? <p className="mt-2 text-sm text-muted">אין מסמכים בחודש הזה.</p> : null}
      {message ? <p className="mt-2 text-sm text-muted">{message}</p> : null}
    </section>
  );
}
