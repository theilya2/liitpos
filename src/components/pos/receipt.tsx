import { formatDiscountAmount, savedDiscountLine } from "@/lib/pos/discount-line";
import { copyMark, documentHeading } from "@/lib/pos/invoice";
import { formatILS } from "@/lib/pos/money";
import { promoRows } from "@/lib/pos/promo";
import { tendersOf } from "@/lib/pos/tender";
import { deviceLabel } from "@/lib/pos/terminal";
import { formatRegisterTime, registerCaption } from "@/lib/pos/register";
import { METHOD_LABEL, type Sale, type SaleLine, type TenderLine } from "@/lib/pos/types";

export type ReceiptPurpose = "screen" | "print" | "digital";

function tenderText(line: TenderLine): string {
  const parts = [METHOD_LABEL[line.method] ?? "תשלום"];
  if (line.terminal) parts.push(deviceLabel(line.terminal));
  if ((line.payments ?? 1) > 1) parts.push(`${line.payments} תשלומים`);
  if (line.voucherCode) parts.push(line.voucherCode);
  return parts.join(" · ");
}

/** "2 × ₪12.00" when more than one unit, so every line shows its unit price. */
function unitText(line: SaleLine): string {
  return `${line.qty} × ${formatILS(line.unitPrice)}`;
}

/** Line under the totals for a document that is not a tax invoice. */
const INTERNAL_RECEIPT_NOTE = "קבלה פנימית. אינה חשבונית מס.";

function sourceLine(sale: Sale): string {
  if (sale.kind !== "credit") return "";
  if (sale.invoice?.creditOfNo) return `עבור חשבונית ${sale.invoice.creditOfNo}`;
  return sale.creditOfNumber ? `עבור קבלה ${sale.creditOfNumber}` : "";
}

function customerLines(sale: Sale): string[] {
  const customer = sale.invoice?.customer;
  if (!customer) return [];
  return [
    customer.name ? `לכבוד ${customer.name}` : "",
    customer.taxId ? `ח.פ. / ע.מ. ${customer.taxId}` : "",
    customer.address,
  ].filter(Boolean);
}

export function receiptPlainText(sale: Sale, purpose: ReceiptPurpose = "digital"): string {
  const credit = sale.kind === "credit";
  const tenders = tendersOf(sale);
  const mark = copyMark(sale, purpose);
  const lines = [
    sale.business.businessName,
    sale.business.ownerName,
    `עוסק מורשה ${sale.business.taxId}`,
    sale.business.address,
    sale.business.phone,
    "",
    documentHeading(sale),
    mark,
    sourceLine(sale),
    formatRegisterTime(sale.createdAt),
    ...customerLines(sale),
    sale.cashierName ? `קופאי ${sale.cashierName}` : "",
    registerCaption(sale.registerNo, sale.registerName),
    sale.channel === "kiosk" ? "הזמנת קיוסק" : "",
    sale.voided ? "מבוטלת" : "",
    "",
    ...sale.lines.map((line) => `${line.name}  ${unitText(line)}  ${formatILS(line.lineTotal)}`),
    "",
    ...promoRows(sale).map((row) => `מבצע  ${row.name}  ${formatILS(row.amount)}`),
    (() => {
      const manual = savedDiscountLine(sale);
      return manual ? `${manual.name}  ${formatDiscountAmount(manual.amount)}` : "";
    })(),
    `סה״כ לפני מע״מ  ${formatILS(sale.net)}`,
    `מע״מ ${sale.vatRate}%  ${formatILS(sale.vatAmount)}`,
    `${credit ? "סה״כ זיכוי" : "סה״כ לתשלום"}  ${formatILS(sale.total)}`,
    sale.rounding !== 0 ? `עיגול מזומן  ${formatILS(sale.rounding)}` : "",
    ...tenders.map((line) => `${credit ? "הוחזר" : "שולם"} ב${tenderText(line)}  ${formatILS(line.amount)}${line.change > 0 ? `  עודף ${formatILS(line.change)}` : ""}`),
    sale.authCode ? `אישור  ${sale.authCode}` : "",
    sale.cardLast4 ? `כרטיס  ****${sale.cardLast4}${sale.cardBrand ? ` ${sale.cardBrand}` : ""}` : "",
    sale.invoice?.allocationNo ? `מספר הקצאה  ${sale.invoice.allocationNo}` : "",
    "",
    sale.business.receiptFooter,
    sale.invoice ? (purpose === "digital" ? "מסמך ממוחשב" : "") : INTERNAL_RECEIPT_NOTE,
  ];
  return lines.filter((line) => line !== "").join("\n");
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? "text-lg font-semibold" : "text-sm"}`}>
      <span className={`min-w-0 break-words ${strong ? "" : "text-muted"}`}>{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

export function ReceiptView({ sale, purpose = "screen" }: { sale: Sale; purpose?: ReceiptPurpose }) {
  const credit = sale.kind === "credit";
  const tenders = tendersOf(sale);
  const manual = savedDiscountLine(sale);
  const mark = copyMark(sale, purpose);
  const source = sourceLine(sale);
  const customer = customerLines(sale);
  return (
    <article className="receipt-sheet mx-auto w-full max-w-sm bg-surface px-4 py-6 text-ink sm:px-5">
      <header className="text-center">
        <h2 className="text-xl font-semibold">{sale.business.businessName}</h2>
        <p className="mt-1 text-sm">{sale.business.ownerName}</p>
        <p className="text-sm text-muted">עוסק מורשה {sale.business.taxId}</p>
        <p className="text-sm text-muted">{sale.business.address}</p>
        <p className="text-sm text-muted" dir="ltr">
          {sale.business.phone}
        </p>
      </header>
      <div className="my-4 border-t border-dashed border-line" />
      <div className="text-center">
        <p className="text-base font-semibold">{documentHeading(sale)}</p>
        {mark ? <p className="text-sm font-semibold">{mark}</p> : null}
      </div>
      <p className="mt-2 text-center text-sm tabular-nums text-muted" dir="ltr">
        {formatRegisterTime(sale.createdAt)}
      </p>
      {source ? <p className="mt-1 text-sm text-muted">{source}</p> : null}
      {customer.length ? (
        <div className="mt-2 rounded-xl bg-paper px-3 py-2 text-sm">
          {customer.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : null}
      {sale.cashierName ? <p className="mt-1 text-sm text-muted">קופאי {sale.cashierName}</p> : null}
      {sale.registerNo ? <p className="mt-1 text-sm text-muted">{registerCaption(sale.registerNo, sale.registerName)}</p> : null}
      {sale.channel === "kiosk" ? <p className="mt-1 text-sm font-medium text-pine">הזמנת קיוסק</p> : null}
      {sale.voided ? <p className="mt-2 text-center text-sm font-semibold text-copper">מבוטלת</p> : null}
      <ul className="mt-4 space-y-2">
        {sale.lines.map((line, index) => (
          <li key={`${line.name}-${index}`} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 break-words">
              {line.name}
              <span className="block text-xs text-muted tabular-nums">{unitText(line)}</span>
            </span>
            <span className="shrink-0 tabular-nums">{formatILS(line.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <div className="my-4 border-t border-dashed border-line" />
      <div className="space-y-1">
        {promoRows(sale).map((row, index) => (
          <Row key={`${row.name}-${index}`} label={`מבצע · ${row.name}`} value={formatILS(row.amount)} />
        ))}
        {manual ? <Row label={manual.name} value={formatDiscountAmount(manual.amount)} /> : null}
        <Row label="סה״כ לפני מע״מ" value={formatILS(sale.net)} />
        <Row label={`מע״מ ${sale.vatRate}%`} value={formatILS(sale.vatAmount)} />
        <Row label={credit ? "סה״כ זיכוי" : "סה״כ לתשלום"} value={formatILS(sale.total)} strong />
        {sale.rounding !== 0 ? <Row label="עיגול מזומן" value={formatILS(sale.rounding)} /> : null}
        {tenders.map((line, index) => (
          <Row key={`${line.method}-${index}`} label={tenderText(line)} value={formatILS(line.amount)} />
        ))}
        {sale.authCode ? <Row label="מספר אישור" value={sale.authCode} /> : null}
        {sale.cardLast4 ? <Row label="כרטיס" value={`****${sale.cardLast4}${sale.cardBrand ? ` ${sale.cardBrand}` : ""}`} /> : null}
        {tenders.some((line) => line.change > 0) ? <Row label="עודף" value={formatILS(sale.change)} /> : null}
        {tenders.filter((line) => line.voucherCode).map((line) => (
          <Row key={line.voucherCode} label="שובר זיכוי" value={line.voucherCode ?? ""} />
        ))}
        {sale.invoice?.allocationNo ? <Row label="מספר הקצאה" value={sale.invoice.allocationNo} /> : null}
      </div>
      <p className="mt-5 text-center text-sm">{sale.business.receiptFooter}</p>
      {sale.invoice ? (
        purpose === "digital" ? <p className="mt-3 text-center text-xs font-semibold">מסמך ממוחשב</p> : null
      ) : (
        <p className="mt-3 text-center text-xs text-muted">קבלה פנימית לניהול הקופה. אינה חשבונית מס ואינה מחליפה דיווח לרשות המסים.</p>
      )}
    </article>
  );
}
