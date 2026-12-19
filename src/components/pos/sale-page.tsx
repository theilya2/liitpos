import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeftRight, Banknote, Calculator, CreditCard, IdCard, Minus, Pause, Plus, Printer, Search, Smartphone, Ticket, Trash2, Wallet, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useOpenPreOrders } from "@/components/pos/use-preorders";
import { CashSheet } from "@/components/pos/cash-sheet";
import { InvoiceCustomerFields, SeriesWaitingNotice } from "@/components/pos/invoice-customer";
import { Numpad } from "@/components/pos/numpad";
import { useDialog } from "@/components/pos/use-dialog";
import { OptionSheet } from "@/components/pos/option-sheet";
import { ReceiptView } from "@/components/pos/receipt";
import { SendReceipt } from "@/components/pos/send-sms";
import { creditBlocker, findCredit, lookupCredit, normalizeCreditCode, selectCredits } from "@/lib/pos/credits";
import { setCustomerPhase } from "@/lib/pos/customer-display";
import { receiptDeliveryOf, saleHasCash } from "@/lib/pos/printer";
import { confirmReceipt, deliverPrint, pulseDrawer, sendKitchenTickets } from "@/lib/pos/receipt-io";
import { formatDiscountAmount, manualDiscountRow } from "@/lib/pos/discount-line";
import { formatILS, formatWhen, moneyFromPad, pushMoneyKey, roundCash, roundMoney } from "@/lib/pos/money";
import { SyncIndicator } from "@/components/pos/cloud-bar";
import { flyChip, LiveTotal, PayBurst } from "@/components/pos/motion";
import { PayRing } from "@/components/pos/pay-ring";
import { pushToast } from "@/components/pos/toasts";
import { optimisticApply, removeForUndo } from "@/lib/pos/motion-cart";
import { buildConfiguredLine, findByCode, mustChoose, needsPicker, shelfPrice } from "@/lib/pos/options";
import { pricedOrPlain, promoHeadline, promoOpen, promoPlan, selectPromos, type PricedCart } from "@/lib/pos/promo";
import { expandTopShelf, selectTopShelf } from "@/lib/pos/shelves";
import { registerCaption } from "@/lib/pos/register";
import { foldTenders, previewTender, remainingExact, type TenderInput } from "@/lib/pos/tender";
import { documentHeading } from "@/lib/pos/invoice";
import { currentUser, invoiceBlocker, isWeekLocked, usePos } from "@/lib/pos/store";
import { chargeTerminal, deviceLabel, isSafeIpv4, MAX_PAYMENTS, paymentPlan } from "@/lib/pos/terminal";
import { METHOD_LABEL, PAYMENT_METHODS, type Category, type Discount, type PaymentMethod, type Product, type Promo, type Sale, type TerminalKind } from "@/lib/pos/types";

const METHOD_ICON = {
  cash: Banknote,
  card: CreditCard,
  club: IdCard,
  bit: Smartphone,
  paybox: Smartphone,
  transfer: ArrowLeftRight,
  voucher: Ticket,
} as const;

function Overlay({
  title,
  onClose,
  footer,
  dismissOnBackdrop = true,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Tap outside closes. Off for the pay sheet, where a stray touch must not drop a payment in progress. */
  dismissOnBackdrop?: boolean;
  /** Main actions. They stay pinned under the scrolling content, so the cashier never scrolls to finish. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useDialog<HTMLDivElement>(onClose);
  const titleId = useId();

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 sm:items-center"
      role="presentation"
      onClick={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full min-h-0 w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-surface text-ink shadow-none outline-none sm:max-w-xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="flex h-12 w-12 items-center justify-center rounded-full bg-paper">
            <X className="size-5" />
          </button>
        </div>
        <div className="scroll-pane min-h-0 flex-1 p-4">{children}</div>
        {footer ? <div className="sheet-footer shrink-0 space-y-2 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,var(--inset-bottom))]">{footer}</div> : null}
      </div>
    </div>
  );
}

function CartPanel({
  onClose,
  onPay,
  onCustom,
  onHeld,
}: {
  onClose?: () => void;
  onPay: () => void;
  onCustom: () => void;
  onHeld: () => void;
}) {
  const cart = usePos((state) => state.cart);
  const discount = usePos((state) => state.discount);
  const held = usePos((state) => state.held);
  const vatRate = usePos((state) => state.settings.vatRate);
  const products = usePos((state) => state.products);
  const promos = usePos((state) => selectPromos(state.settings.promos));
  const setQty = usePos((state) => state.setQty);
  const removeLine = usePos((state) => state.removeLine);
  const setDiscount = usePos((state) => state.setDiscount);
  const holdCart = usePos((state) => state.holdCart);
  const clearCart = usePos((state) => state.clearCart);
  const totals = pricedOrPlain(cart, products, promos, discount, vatRate);
  const count = cart.reduce((sum, line) => sum + line.qty, 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <h2 className="text-lg font-semibold">הסל</h2>
          <p className="text-sm text-muted">{count === 0 ? "אין פריטים" : `${count} פריטים`}</p>
        </div>
        <div className="flex gap-2">
          {onClose ? (
            <button type="button" onClick={onClose} className="h-12 rounded-xl bg-paper px-3 text-sm font-medium">
              חזרה
            </button>
          ) : null}
          <button
            type="button"
            onClick={clearCart}
            disabled={!cart.length}
            className="h-12 rounded-xl bg-paper px-3 text-sm font-medium disabled:opacity-40"
          >
            ניקוי
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {cart.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">הסל ריק. בוחרים מוצר מהמדף, או מוסיפים פריט חופשי.</p>
        ) : (
          <ul className="space-y-3">
            {cart.map((line) => (
              <li key={line.key} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{line.name}</p>
                  <p className="text-sm tabular-nums text-muted">{formatILS(line.unitPrice)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="הפחתה"
                    onClick={() => setQty(line.key, line.qty - 1)}
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-paper"
                  >
                    <Minus className="size-4" />
                  </button>
                  <span className="w-8 text-center text-base font-semibold tabular-nums">{line.qty}</span>
                  <button
                    type="button"
                    aria-label="הוספה"
                    onClick={() => setQty(line.key, line.qty + 1)}
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-paper"
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
                <span className="w-20 text-end text-sm font-semibold tabular-nums">{formatILS(roundMoney(line.unitPrice * line.qty))}</span>
                <button type="button" aria-label="הסרת פריט" onClick={() => removeLine(line.key)} className="flex h-12 w-12 items-center justify-center rounded-full text-copper">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="shrink-0 space-y-3 border-t border-line px-4 py-3">
        <div className="flex flex-wrap gap-2">
          {[5, 10, 15].map((percent) => {
            const active = discount?.kind === "percent" && discount.value === percent;
            return (
              <button
                key={percent}
                type="button"
                onClick={() => setDiscount(active ? null : { kind: "percent", value: percent })}
                className={`h-12 rounded-full px-3 text-sm ${active ? "bg-copper text-pine-ink" : "bg-copper-soft text-copper"}`}
              >
                {percent}%
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDiscount(discount?.kind === "amount" && discount.value === 5 ? null : { kind: "amount", value: 5 })}
            className={`h-12 rounded-full px-3 text-sm ${discount?.kind === "amount" && discount.value === 5 ? "bg-copper text-pine-ink" : "bg-copper-soft text-copper"}`}
          >
            ₪5
          </button>
          <button type="button" onClick={onCustom} className="h-12 rounded-full bg-paper px-3 text-sm">
            פריט חופשי
          </button>
        </div>
        <div className="space-y-1 text-sm">
          <PromoRows totals={totals} />
          <ManualDiscount discount={discount} amount={totals.discountAmount} />
          <div className="flex justify-between text-muted">
            <span>מתוכם מע״מ {vatRate}%</span>
            <span className="tabular-nums">{formatILS(totals.vat)}</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="font-medium">לתשלום</span>
            <span className="text-2xl font-semibold tabular-nums text-copper">{formatILS(totals.total)}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              holdCart();
              onClose?.();
            }}
            disabled={!cart.length}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-paper text-sm font-medium disabled:opacity-40"
          >
            <Pause className="size-4" />
            השהיה
          </button>
          <button
            type="button"
            onClick={onHeld}
            className="flex h-12 items-center justify-center rounded-2xl bg-paper text-sm font-medium"
          >
            מושהות {held.length > 0 ? `(${held.length})` : ""}
          </button>
        </div>
        <button
          type="button"
          onClick={onPay}
          disabled={!cart.length || totals.total <= 0}
          className="h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40"
        >
          תשלום
        </button>
      </div>
    </div>
  );
}

function PaySheet({ onClose, onDone, seed }: { onClose: () => void; onDone: (sale: Sale) => void; seed?: { code: string } | null }) {
  const cart = usePos((state) => state.cart);
  const discount = usePos((state) => state.discount);
  const settings = usePos((state) => state.settings);
  const nextReceipt = usePos((state) => state.nextReceipt);
  const lastGoodSync = usePos((state) => state.lastGoodSync);
  const appliedReleaseAt = usePos((state) => state.appliedReleaseAt);
  const products = usePos((state) => state.products);
  const checkout = usePos((state) => state.checkout);
  const seriesBlocked = usePos(invoiceBlocker);
  const credits = usePos((state) => selectCredits(state.credits));
  const seeded = seed ? findCredit(credits, seed.code) : null;
  const totals = pricedOrPlain(cart, products, settings.promos, discount, settings.vatRate);
  const [method, setMethod] = useState<PaymentMethod>(seeded ? "voucher" : "cash");
  const [pad, setPad] = useState("");
  const [voucherCode, setVoucherCode] = useState(seeded?.number ?? "");
  const seededOnce = useRef(false);
  const [payments, setPayments] = useState(1);
  const [device, setDevice] = useState<TerminalKind>("android");
  const [phase, setPhase] = useState<"idle" | "wait" | "ok" | "fail">("idle");
  const [message, setMessage] = useState("");
  const [shake, setShake] = useState(0);
  const [inputs, setInputs] = useState<TenderInput[]>([]);
  const [manual, setManual] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const folded = foldTenders(Math.max(totals.total, 0.01), inputs);
  const taken = folded?.tenders ?? [];
  const remaining = totals.total > 0 ? (folded?.remaining ?? totals.total) : 0;
  const cashDue = roundCash(remaining);
  const slice = pad === "" ? (method === "cash" ? cashDue : remaining) : moneyFromPad(pad);
  const draft = remaining > 0.001 ? previewTender(remaining, { method, tendered: slice, payments }) : null;
  const draftCloses = Boolean(draft && remainingExact(totals.total, [...taken, draft]) <= 0.001);
  const plan = paymentPlan(draft?.amount || remaining, payments);
  const ready = {
    android: isSafeIpv4(settings.androidTerminal.ip),
    pinpad: isSafeIpv4(settings.pinpad.ip),
  };
  const endpoint = device === "android" ? settings.androidTerminal : settings.pinpad;
  const deviceReady = ready[device];
  const tooSmall = plan.count > 1 && plan.rest < 1;

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!seeded || seededOnce.current) return;
    seededOnce.current = true;
    const cap = Math.min(seeded.balance, totals.total);
    if (cap > 0) setPad(cap.toFixed(2));
  }, [seeded, totals.total]);

  useEffect(() => {
    const ring = phase === "wait" ? "wait" : phase === "ok" ? "ok" : phase === "fail" ? "fail" : "";
    const status = phase === "wait" ? "ממתינים למסוף" : phase === "ok" ? "אושר" : phase === "fail" ? message || "התשלום לא עבר" : METHOD_LABEL[method];
    setCustomerPhase({ mode: "pay", status, ring });
  }, [message, method, phase]);

  function closeWith(next: TenderInput[]) {
    const block = creditBlocker(selectCredits(usePos.getState().credits), next, Date.now());
    if (block) {
      setMessage(block);
      setShake((value) => value + 1);
      return;
    }
    const waiting = invoiceBlocker(usePos.getState());
    if (waiting) {
      setMessage(waiting);
      setShake((value) => value + 1);
      return;
    }
    const sale = checkout({ tenders: next });
    if (!sale) {
      setMessage("היתרה עוד לא כוסתה.");
      setShake((value) => value + 1);
      return;
    }
    onDone(sale);
  }

  function pushDraft(extra?: Partial<TenderInput>) {
    let tendered = slice;
    let code = "";
    if (method === "voucher") {
      code = normalizeCreditCode(extra?.voucherCode || voucherCode);
      if (!code) {
        setMessage("צריך קוד שובר");
        return;
      }
      const credit = findCredit(credits, code);
      if (credit) tendered = Math.min(slice, credit.balance);
    }
    const input: TenderInput = {
      method,
      tendered,
      payments,
      terminal: method === "card" || method === "club" ? device : null,
      ...(code ? { voucherCode: code } : {}),
      ...extra,
    };
    const nextInputs = [...inputs, input];
    const next = foldTenders(totals.total, nextInputs);
    if (!next) {
      setMessage("הסכום גדול מהיתרה.");
      setShake((value) => value + 1);
      return;
    }
    setInputs(nextInputs);
    setPad("");
    setPayments(1);
    setMessage("");
    setPhase("idle");
    if (next.remaining <= 0.001) closeWith(nextInputs);
  }

  async function sendToTerminal() {
    if (!deviceReady || tooSmall || phase === "wait" || !draft) return;
    if (isWeekLocked(lastGoodSync, appliedReleaseAt)) {
      setPhase("fail");
      setMessage("הקופה נעולה עד שחרור בלוח הבקרה.");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("wait");
    setMessage("");
    const result = await chargeTerminal({
      endpoint,
      amount: slice,
      payments: plan.count,
      method: method === "club" ? "club" : "credit",
      receipt: nextReceipt,
      signal: controller.signal,
    });
    if (controller.signal.aborted) return;
    abortRef.current = null;
    if (!result.ok) {
      setPhase("fail");
      setMessage(result.message);
      return;
    }
    setPhase("ok");
    await new Promise((resolve) => window.setTimeout(resolve, 280));
    if (controller.signal.aborted) return;
    pushDraft({
      tendered: slice,
      payments: plan.count,
      terminal: device,
      authCode: result.auth,
      cardLast4: result.last4,
      cardBrand: result.brand,
    });
  }

  function recordManual() {
    const auth = manual.trim();
    if (auth.length < 4) return;
    pushDraft({ authCode: auth, terminal: deviceReady ? device : null, payments: plan.count });
  }

  const cardBusy = phase === "wait" || phase === "ok";
  const footer = seriesBlocked ? null : remaining <= 0.001 ? (
      <button type="button" onClick={() => closeWith(inputs)} className="h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink">
        סיום
      </button>
    ) : method === "cash" ? (
      <>
        {message ? <p role="alert" className="text-center text-sm text-copper">{message}</p> : null}
        {(draft?.change ?? 0) > 0 ? (
          <p className="flex items-baseline justify-between rounded-xl bg-pine-soft px-3 py-1.5 text-pine" aria-live="polite">
            <span className="text-sm font-semibold">עודף ללקוח</span>
            <span className="text-2xl font-bold tabular-nums">{formatILS(draft?.change ?? 0)}</span>
          </p>
        ) : null}
        <button
          type="button"
          disabled={!draft}
          onClick={() => pushDraft()}
          className="h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40"
        >
          {draftCloses ? "אישור ופתיחת מגירה" : "הוספת מזומן"}
        </button>
      </>
    ) : method === "card" || method === "club" ? (
      <>
        {message ? <p role="alert" className="text-center text-sm text-copper">{message}</p> : null}
        {phase === "ok" ? (
          <p className="text-center text-sm font-semibold text-pine">אושר</p>
        ) : phase === "wait" ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="h-14 w-full rounded-2xl bg-paper text-lg font-semibold ring-1 ring-line"
          >
            ממתינים למסוף… ביטול
          </button>
        ) : (
          <button
            type="button"
            disabled={!deviceReady || tooSmall || !draft}
            onClick={() => void sendToTerminal()}
            className="h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40"
          >
            שליחה ל{deviceLabel(device)}
          </button>
        )}
        {cardBusy ? null : (
          <button type="button" disabled={!draft} onClick={() => pushDraft()} className="h-12 w-full rounded-2xl bg-paper text-sm font-semibold ring-1 ring-line disabled:opacity-40">
            {draftCloses ? "סגירה בלי מסוף" : "הוספת הסכום בלי מסוף"}
          </button>
        )}
      </>
    ) : (
      <>
        {message ? <p role="alert" className="text-center text-sm text-copper">{message}</p> : null}
        <button type="button" disabled={!draft} onClick={() => pushDraft()} className="h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40">
          {draftCloses ? `סיום ב${METHOD_LABEL[method]}` : `הוספת ${METHOD_LABEL[method]}`}
        </button>
      </>
    );

  return (
    <Overlay
      title="תשלום"
      footer={footer}
      dismissOnBackdrop={false}
      onClose={() => {
        abortRef.current?.abort();
        onClose();
      }}
    >
      <p className="text-center text-sm text-muted">יתרה · כולל מע״מ {settings.vatRate}%</p>
      <p key={shake} className={`mt-1 text-center text-4xl font-semibold tabular-nums text-copper ${shake ? "shake-flash rounded-2xl" : ""}`}>{formatILS(remaining)}</p>
      <p className="mt-1 text-center text-sm text-muted">סכום החשבון {formatILS(totals.total)}</p>
      {totals.hits.length ? (
        <div className="mt-1 space-y-1">
          {totals.hits.map((hit) => (
            <p key={hit.id} className="text-center text-sm text-pine">
              מבצע {hit.name} · {formatILS(hit.amount)}
            </p>
          ))}
        </div>
      ) : totals.promoAmount > 0 ? (
        <p className="mt-1 text-center text-sm text-pine">מבצע {totals.promoLabel} · {formatILS(totals.promoAmount)}</p>
      ) : null}
      <ManualDiscount discount={discount} amount={totals.discountAmount} />
      <InvoiceCustomerFields net={totals.net} />
      <SeriesWaitingNotice />
      {taken.length ? (
        <ul className="mt-3 space-y-2">
          {taken.map((line, index) => (
            <li key={`${line.method}-${index}`} className="flex items-center gap-2 rounded-xl bg-paper px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                {METHOD_LABEL[line.method]}
                {line.change > 0 ? ` · עודף ${formatILS(line.change)}` : ""}
              </span>
              <span className="font-semibold tabular-nums">{formatILS(line.amount)}</span>
              {index === taken.length - 1 && remaining > 0.001 ? (
                <button type="button" onClick={() => setInputs((current) => current.slice(0, -1))} className="h-12 rounded-xl px-3 text-copper">
                  הסרה
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {remaining > 0.001 && !seriesBlocked ? (
      <div className="mt-4 grid grid-cols-4 gap-2">
        {PAYMENT_METHODS.map((item) => {
          const Icon = METHOD_ICON[item];
          const active = method === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setMethod(item);
                setPhase("idle");
                setMessage("");
                setPad("");
              }}
              aria-pressed={active}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-sm ${active ? "bg-pine font-semibold text-pine-ink" : "bg-paper text-ink ring-1 ring-line"}`}
            >
              <Icon className="size-5" aria-hidden="true" />
              {METHOD_LABEL[item]}
            </button>
          );
        })}
      </div>
      ) : null}
      {seriesBlocked ? (
        <p role="alert" className="mt-4 rounded-2xl bg-copper-soft p-3 text-center text-sm text-[#9d174d]">{seriesBlocked}</p>
      ) : remaining <= 0.001 ? (
        <p className="mt-4 text-center text-base font-semibold text-pine">החשבון שולם במלואו.</p>
      ) : method === "cash" ? (
        <div className="mt-4 space-y-3">
          <div className="rounded-2xl bg-paper px-4 py-3">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-muted">התקבל</span>
              <span className="text-2xl font-semibold tabular-nums">{pad === "" ? formatILS(cashDue) : formatILS(moneyFromPad(pad))}</span>
            </div>
            <div className="mt-1 flex items-baseline justify-between text-sm">
              <span className="text-muted">{(draft?.change ?? 0) > 0 ? "עודף" : "ליתרה"}</span>
              <span className="font-semibold tabular-nums text-pine">{formatILS(draft?.change ?? 0)}</span>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-2">
            <button type="button" onClick={() => setPad(String(cashDue))} className="h-12 rounded-xl bg-pine-soft text-sm font-medium text-pine">
              מדויק
            </button>
            {[20, 50, 100, 200].map((bill) => (
              <button key={bill} type="button" onClick={() => setPad(String(bill))} className="h-12 rounded-xl bg-paper text-sm font-semibold ring-1 ring-line">
                {bill}
              </button>
            ))}
          </div>
          <Numpad onKey={(key) => setPad((current) => pushMoneyKey(current, key))} />
          <p className="text-center text-xs text-muted">אפשר לחלק לכמה אמצעים. עודף מחושב רק על המזומן, והוא מעוגל לעשר אגורות.</p>
        </div>
      ) : method === "card" || method === "club" ? (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {(["android", "pinpad"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setDevice(kind)}
                className={`h-14 rounded-2xl text-sm ${device === kind ? "bg-pine font-semibold text-pine-ink" : "bg-paper ring-1 ring-line"}`}
              >
                {deviceLabel(kind)}
                <span className="mt-0.5 block text-xs font-normal opacity-80">{ready[kind] ? "מוגדר" : "בלי כתובת"}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-3 py-2">
            <button
              type="button"
              aria-label="פחות תשלומים"
              disabled={payments <= 1 || phase === "wait"}
              onClick={() => setPayments((current) => Math.max(1, current - 1))}
              className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface text-xl disabled:opacity-40"
            >
              −
            </button>
            <div className="text-center">
              <p className="text-lg font-semibold tabular-nums">{plan.count === 1 ? "חיוב אחד" : `${plan.count} תשלומים`}</p>
              <p className="text-xs text-muted">
                {plan.count === 1
                  ? "בלי פריסה"
                  : plan.first === plan.rest
                    ? `${formatILS(plan.rest)} כל תשלום`
                    : `ראשון ${formatILS(plan.first)} · ואז ${formatILS(plan.rest)}`}
              </p>
            </div>
            <button
              type="button"
              aria-label="עוד תשלומים"
              disabled={payments >= MAX_PAYMENTS || phase === "wait"}
              onClick={() => setPayments((current) => Math.min(MAX_PAYMENTS, current + 1))}
              className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface text-xl disabled:opacity-40"
            >
              +
            </button>
          </div>
          <p className="text-center text-xs text-muted">
            {deviceReady ? `נשלח אל ${endpoint.ip}:${endpoint.port}` : "המנהל מגדיר את כתובת המסוף בהגדרות. אותה כתובת צריכה להיות גם במכשיר עצמו."}
          </p>
          {tooSmall ? <p className="shake-flash rounded-xl text-center text-sm text-copper">כל תשלום צריך להיות לפחות שקל.</p> : null}
          {phase === "wait" || phase === "ok" || phase === "fail" ? <PayRing phase={phase === "ok" ? "ok" : phase === "fail" ? "fail" : "wait"} /> : null}
          {phase === "fail" ? (
            <div className="space-y-2">
              <label className="block text-sm text-muted">
                אם יצא אישור במסוף, רושמים את המספר
                <input
                  value={manual}
                  onChange={(event) => setManual(event.target.value.replace(/[^\d]/g, "").slice(0, 8))}
                  inputMode="numeric"
                  dir="ltr"
                  className="mt-1 h-12 w-full rounded-xl bg-paper px-3 text-ink ring-1 ring-line tabular-nums"
                />
              </label>
              <button type="button" disabled={manual.trim().length < 4} onClick={recordManual} className="h-12 w-full rounded-2xl bg-paper text-sm font-medium ring-1 ring-line disabled:opacity-40">
                רישום האישור
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {method === "voucher" ? (
            <label className="block text-sm">
              <span className="mb-1 block text-muted">קוד שובר</span>
              <input value={voucherCode} onChange={(event) => setVoucherCode(event.target.value.toUpperCase())} dir="ltr" className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line tabular-nums" />
            </label>
          ) : null}
          <p className="text-center text-sm text-muted">שדה ריק מחייב את כל היתרה, {formatILS(remaining)}.</p>
          <Numpad onKey={(key) => setPad((current) => pushMoneyKey(current, key))} />
        </div>
      )}
    </Overlay>
  );
}

function DoneSheet({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const delivery = usePos((state) => receiptDeliveryOf(state.settings));
  const [choice, setChoice] = useState<"print" | "digital" | null>(delivery === "ask" ? null : delivery);

  useEffect(() => {
    if (delivery === "print") {
      void confirmReceipt(sale);
      return;
    }
    void sendKitchenTickets(sale);
    if (saleHasCash(sale) && usePos.getState().settings.openDrawer !== false) {
      usePos.getState().openDrawer();
      void pulseDrawer();
    }
  }, [delivery, sale]);

  async function printChosen() {
    setChoice("print");
    const cash = saleHasCash(sale) && usePos.getState().settings.openDrawer !== false;
    if (cash) usePos.getState().openDrawer();
    await deliverPrint(sale, { kick: cash });
  }

  return (
    <Overlay
      title={documentHeading(sale)}
      onClose={onClose}
      footer={
        <>
          {delivery === "ask" && !choice ? (
            <>
              <p className="text-center text-base font-semibold">קבלה מודפסת או דיגיטלית?</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => void printChosen()} className="min-h-14 rounded-2xl bg-pine-soft text-base font-semibold text-pine">
                  מודפסת
                </button>
                <button type="button" onClick={() => setChoice("digital")} className="min-h-14 rounded-2xl bg-paper text-base font-semibold ring-1 ring-line">
                  דיגיטלית
                </button>
              </div>
            </>
          ) : null}
          <button type="button" data-autofocus onClick={onClose} className="min-h-14 w-full rounded-2xl bg-pine px-3 text-lg font-semibold text-pine-ink">
            מכירה חדשה
          </button>
        </>
      }
    >
      <PayBurst />
      <p className="mb-3 text-center text-lg font-semibold text-pine">התשלום נקלט</p>
      {sale.change > 0 ? (
        <p className="mb-3 flex items-baseline justify-between rounded-2xl bg-pine-soft px-4 py-3 text-pine">
          <span className="text-base font-semibold">עודף ללקוח</span>
          <span className="text-3xl font-bold tabular-nums">{formatILS(sale.change)}</span>
        </p>
      ) : null}
      <ReceiptView sale={sale} />
      {delivery === "ask" && !choice ? null : (
        <>
          {choice !== "digital" ? (
            <button
              type="button"
              onClick={() => void deliverPrint(sale)}
              className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-paper px-3 py-2 text-sm font-medium ring-1 ring-line"
            >
              <Printer className="size-4 shrink-0" />
              הדפסה
            </button>
          ) : (
            <button type="button" onClick={() => void printChosen()} className="mt-4 min-h-12 w-full rounded-2xl bg-paper px-3 text-sm ring-1 ring-line">
              הדפסה בכל זאת
            </button>
          )}
          {choice === "digital" || delivery === "digital" || delivery === "print" ? <SendReceipt sale={sale} /> : null}
        </>
      )}
    </Overlay>
  );
}

function CustomSheet({ onClose }: { onClose: () => void }) {
  const addCustomItem = usePos((state) => state.addCustomItem);
  const [name, setName] = useState("כללי");
  const [pad, setPad] = useState("");
  const price = moneyFromPad(pad);

  return (
    <Overlay title="פריט חופשי" onClose={onClose}>
      <label className="block">
        <span className="mb-1 block text-sm text-muted">שם</span>
        <input value={name} onChange={(event) => setName(event.target.value)} className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line" />
      </label>
      <p className="mt-4 text-center text-3xl font-semibold tabular-nums">{formatILS(price)}</p>
      <div className="mt-3">
        <Numpad onKey={(key) => setPad((current) => pushMoneyKey(current, key))} />
      </div>
      <button
        type="button"
        disabled={!name.trim() || price <= 0}
        onClick={() => {
          addCustomItem(name, price);
          onClose();
        }}
        className="mt-4 h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40"
      >
        הוספה לסל
      </button>
    </Overlay>
  );
}

function HeldSheet({ onClose }: { onClose: () => void }) {
  const held = usePos((state) => state.held);
  const vatRate = usePos((state) => state.settings.vatRate);
  const products = usePos((state) => state.products);
  const promos = usePos((state) => selectPromos(state.settings.promos));
  const resumeHeld = usePos((state) => state.resumeHeld);
  const discardHeld = usePos((state) => state.discardHeld);

  return (
    <Overlay title="סלים מושהים" onClose={onClose}>
      {held.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">אין סלים ממתינים. אפשר להשהות סל פעיל ולחזור אליו.</p>
      ) : (
        <ul className="space-y-3">
          {held.map((order) => {
            const totals = pricedOrPlain(order.lines, products, promos, order.discount, vatRate);
            return (
              <li key={order.id} className="rounded-2xl bg-paper p-3 ring-1 ring-line">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-muted">{formatWhen(order.createdAt)}</span>
                  <span className="font-semibold tabular-nums">{formatILS(totals.total)}</span>
                </div>
                <p className="mt-1 text-sm">{order.lines.map((line) => `${line.name} ×${line.qty}`).join(" · ")}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resumeHeld(order.id);
                      onClose();
                    }}
                    className="h-12 rounded-xl bg-pine text-sm font-semibold text-pine-ink"
                  >
                    החזרה לסל
                  </button>
                  <button type="button" onClick={() => discardHeld(order.id)} className="h-12 rounded-xl bg-surface text-sm text-copper ring-1 ring-line">
                    מחיקה
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Overlay>
  );
}


function ManualDiscount({ discount, amount }: { discount: Discount; amount: number }) {
  const row = manualDiscountRow(discount, amount);
  if (!row) return null;
  return (
    <div className="flex justify-between gap-3 text-copper">
      <span className="min-w-0 truncate">{row.name}</span>
      <span className="shrink-0 tabular-nums">{formatDiscountAmount(row.amount)}</span>
    </div>
  );
}

function PromoRows({ totals }: { totals: PricedCart }) {
  if (totals.hits.length) {
    return totals.hits.map((hit) => (
      <div key={hit.id} className="deal-in flex justify-between gap-3 text-pine">
        <span className="min-w-0 truncate">מבצע · {hit.name}</span>
        <span className="shrink-0 tabular-nums">{formatILS(hit.amount)}</span>
      </div>
    ));
  }
  if (totals.promoAmount <= 0) return null;
  return (
    <div className="deal-in flex justify-between gap-3 text-pine">
      <span className="min-w-0 truncate">מבצע{totals.promoLabel ? ` · ${totals.promoLabel}` : ""}</span>
      <span className="shrink-0 tabular-nums">{formatILS(totals.promoAmount)}</span>
    </div>
  );
}

function SwipeLine({ label, selected, onSelect, onDelete, children }: { label: string; selected: boolean; onSelect: () => void; onDelete: () => void; children: ReactNode }) {
  const origin = useRef<number | null>(null);
  const [shift, setShift] = useState(0);
  return (
    <div className="relative mb-1 overflow-hidden rounded-xl">
      <div className="absolute inset-0 flex items-center justify-end bg-[#e11d63] px-3 text-xs font-semibold text-white">מחיקה</div>
      <div
        tabIndex={0}
        role="group"
        aria-label={selected ? `${label}, נבחרה` : label}
        style={{ transform: `translateX(${shift}px)` }}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest("button")) return;
          origin.current = event.clientX;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (origin.current === null) return;
          setShift(Math.max(-110, Math.min(110, event.clientX - origin.current)));
        }}
        onPointerUp={(event) => {
          if (origin.current === null) return;
          const dx = event.clientX - origin.current;
          origin.current = null;
          setShift(0);
          if (Math.abs(dx) > 72) onDelete();
        }}
        onPointerCancel={() => {
          origin.current = null;
          setShift(0);
        }}
        onClick={() => onSelect()}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect();
          }
          if (event.key === "Delete" || event.key === "Backspace") onDelete();
        }}
        className={`relative flex w-full flex-wrap items-center gap-2 rounded-xl px-1.5 py-1 text-start ${selected ? "bg-pine-soft ring-2 ring-pine" : "bg-paper"}`}
      >
        {children}
        {selected ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-copper-soft text-sm font-semibold text-[#9d174d]"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            הסרת השורה
          </button>
        ) : null}
      </div>
    </div>
  );
}

function ShelfTile({ product, qty, onAdd }: { product: Product; qty: number; onAdd: () => void }) {
  const priced = shelfPrice(product);
  const onHand = product.variants?.filter((variant) => variant.active).length
    ? product.variants.filter((variant) => variant.active).reduce((sum, variant) => sum + variant.stock, 0)
    : product.stock;
  const remaining = product.trackStock ? onHand - qty : null;
  const out = remaining !== null && remaining <= 0;
  return (
    <button
      type="button"
      disabled={out}
      onClick={(event) => {
        flyChip(event.currentTarget, product.name);
        onAdd();
      }}
      className="product-card flex min-h-12 min-w-0 flex-col overflow-hidden rounded-xl bg-surface text-center ring-1 ring-line disabled:opacity-50"
    >
      <span className="product-photo relative block w-full overflow-hidden bg-pine-soft">
        {product.image ? (
          <img src={product.image} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center text-base font-semibold text-pine">{product.name.slice(0, 1)}</span>
        )}
        {qty > 0 ? (
          <span className="absolute end-1 top-1 rounded-full bg-pine px-1.5 text-xs font-semibold text-pine-ink tabular-nums" aria-label={`${qty} בחשבון`}>{qty}</span>
        ) : null}
        {out ? <span className="absolute inset-x-0 bottom-0 bg-ink/80 py-0.5 text-xs font-semibold text-white">אזל במלאי</span> : null}
      </span>
      <span className="flex min-h-12 w-full flex-col items-center justify-center gap-0.5 px-1.5 py-1.5">
        <span className="line-clamp-2 min-h-[2.5em] w-full text-sm font-medium leading-tight">{product.name}</span>
        <span className="text-sm font-semibold leading-none tabular-nums whitespace-nowrap text-copper">{priced.from ? `מ־${formatILS(priced.amount)}` : formatILS(priced.amount)}</span>
      </span>
    </button>
  );
}

export function SalePage() {
  const products = usePos((state) => state.products);
  const cart = usePos((state) => state.cart);
  const discount = usePos((state) => state.discount);
  const vatRate = usePos((state) => state.settings.vatRate);
  const promos = usePos((state) => selectPromos(state.settings.promos));
  const topShelf = usePos((state) => selectTopShelf(state.settings.topShelf));
  const categories = usePos((state) => state.categories);
  const businessName = usePos((state) => state.settings.businessName);
  const registerNo = usePos((state) => state.registerNo);
  const registerName = usePos((state) => state.registerName);
  const registerBusinessId = usePos((state) => state.registerBusinessId);
  const registerRevoked = usePos((state) => state.registerRevoked);
  const activeStoreId = usePos((state) => state.activeStoreId);
  const registerLine = !registerRevoked && registerBusinessId === activeStoreId ? registerCaption(registerNo, registerName) : "";
  const sales = usePos((state) => state.sales);
  const user = usePos(currentUser);
  const openDrawer = usePos((state) => state.openDrawer);
  const lock = usePos((state) => state.lock);
  const addProductToCart = usePos((state) => state.addProductToCart);
  const addCartLine = usePos((state) => state.addCartLine);
  const [config, setConfig] = useState<{ product: Product; variantId: string | null; qty?: number } | null>(null);
  const [offer, setOffer] = useState<Promo | null>(null);
  const addCustomItem = usePos((state) => state.addCustomItem);
  const removeLine = usePos((state) => state.removeLine);
  const restoreLine = usePos((state) => state.restoreLine);
  const setQty = usePos((state) => state.setQty);
  const holdCart = usePos((state) => state.holdCart);
  const resumeHeld = usePos((state) => state.resumeHeld);
  const held = usePos((state) => state.held);
  const setDiscount = usePos((state) => state.setDiscount);
  const logo = usePos((state) => state.settings.logo);
  const markKiosk = usePos((state) => state.markKiosk);
  const [query, setQuery] = useState("");
  const [announce, setAnnounce] = useState("");
  const [shelfCat, setShelfCat] = useState("all");
  const [pad, setPad] = useState("");
  const [qtyPad, setQtyPad] = useState("");
  const [padMode, setPadMode] = useState<"price" | "qty">("price");
  const [padOpen, setPadOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [paySeed, setPaySeed] = useState<{ code: string } | null>(null);
  const [cashOpen, setCashOpen] = useState(false);
  const [done, setDone] = useState<Sale | null>(null);
  const [note, setNote] = useState("");

  const totals = pricedOrPlain(cart, products, promos, discount, vatRate);
  const count = cart.reduce((sum, line) => sum + line.qty, 0);
  const dateLabel = new Date().toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long" });

  const qtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      if (!line.productId) continue;
      map.set(line.productId, (map.get(line.productId) ?? 0) + line.qty);
    }
    return map;
  }, [cart]);

  const upper = useMemo(() => expandTopShelf(products, topShelf.length ? topShelf : undefined, query), [products, query, topShelf]);
  const shelfCategories = useMemo(() => {
    const ids = new Set(upper.map((product) => product.categoryId));
    return categories.filter((category) => ids.has(category.id));
  }, [categories, upper]);
  const activeCat = shelfCat !== "all" && shelfCategories.some((category) => category.id === shelfCat) ? shelfCat : "all";
  const shelfProducts = activeCat === "all" ? upper : upper.filter((product) => product.categoryId === activeCat);
  const livePromos = promos.filter((promo) => promoOpen(promo, new Date()));
  const phoneOrders = useOpenPreOrders();
  const phoneNew = phoneOrders.filter((order) => order.status === "new").length;
  const incoming = useMemo(
    () => sales.filter((sale) => sale.channel === "kiosk" && sale.kioskStatus === "new" && !sale.voided).slice(0, 3),
    [sales],
  );

  const addByQuery = useCallback(
    (raw: string) => {
      const q = raw.trim();
      if (!q) return false;
      const scanned = lookupCredit(selectCredits(usePos.getState().credits), q, Date.now());
      if (scanned.credit) {
        if (scanned.blocked) {
          setNote(scanned.blocked);
          return true;
        }
        if (!usePos.getState().cart.length) {
          setNote("קודם מוסיפים פריטים לסל, ואז סורקים את השובר.");
          return true;
        }
        setPaySeed({ code: scanned.credit.number });
        setPayOpen(true);
        setNote(`שובר ${scanned.credit.number} · יתרה ${formatILS(scanned.credit.balance)}`);
        return true;
      }
      const active = products.filter((product) => product.active);
      const coded = findByCode(active, q);
      if (coded) {
        if (coded.variant) {
          if (mustChoose(coded.product)) {
            setConfig({ product: coded.product, variantId: coded.variant.id });
            return true;
          }
          const line = buildConfiguredLine({ product: coded.product, variantId: coded.variant.id, picks: [], qty: 1 });
          const ok = Boolean(line && addCartLine(line));
          if (!ok) setNote(`${coded.product.name} אזל מהמלאי.`);
          return ok;
        }
        if (needsPicker(coded.product)) {
          setConfig({ product: coded.product, variantId: null });
          return true;
        }
        return tryAdd(coded.product);
      }
      const matches = active.filter((product) => product.name.includes(q));
      if (matches.length === 1) {
        return tryAdd(matches[0]);
      }
      return false;
    },
    [products, addProductToCart, addCartLine],
  );

  useEffect(() => {
    let buffer = "";
    let timer = 0;
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      if (event.key === "Enter") {
        if (buffer && addByQuery(buffer)) setQuery("");
        buffer = "";
        return;
      }
      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        buffer += event.key;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          buffer = "";
        }, 80);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addByQuery]);

  const drawer = useCallback(async () => {
    openDrawer();
    const result = await pulseDrawer();
    setNote(result === "sent" ? "נשלח פולס למגירה." : "הפתיחה נרשמה. אין חיבור USB — פותחים את המגירה ידנית.");
  }, [openDrawer]);

  const lastReceipt = useCallback(() => {
    const sale = sales.find((item) => !item.voided);
    if (!sale) {
      setNote("אין קבלה להדפסה.");
      return;
    }
    void deliverPrint(sale);
  }, [sales]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "F4") {
        event.preventDefault();
        void drawer();
      } else if (event.key === "F8") {
        event.preventDefault();
        lastReceipt();
      } else if (event.key === "F2" && count > 0) {
        event.preventDefault();
        setPayOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, lastReceipt, count]);

  useEffect(() => {
    if (done) setCustomerPhase({ mode: "thanks", saleId: done.id });
    else if (!payOpen) setCustomerPhase({ mode: "selling" });
  }, [done, payOpen]);

  useEffect(() => () => setCustomerPhase({ mode: "selling" }), []);

  const amount = moneyFromPad(pad);

  function addAmount() {
    if (amount <= 0) {
      setNote("מקלידים סכום, למשל 45.50, ואז הוסף.");
      return;
    }
    addCustomItem("מוצר כללי", amount);
    setPad("");
    setSelectedKey(null);
    setNote("");
  }

  function dropLine(key: string) {
    const result = removeForUndo(usePos.getState().cart, key);
    if (!result.removed) return;
    removeLine(key);
    setSelectedKey(null);
    const removed = result.removed;
    const index = result.index;
    pushToast("השורה הוסרה", {
      ttl: 5000,
      actionLabel: "ביטול",
      onAction: () => restoreLine(removed, index),
    });
  }

  function deleteLine() {
    const key = selectedKey && cart.some((line) => line.key === selectedKey) ? selectedKey : cart[cart.length - 1]?.key;
    if (!key) return;
    dropLine(key);
  }

  function tryAdd(product: Product) {
    const previous = usePos.getState().cart;
    const ok = addProductToCart(product);
    const outcome = optimisticApply(previous, ok ? { ok: true, next: usePos.getState().cart } : { ok: false, message: `${product.name} אזל מהמלאי.` });
    if (outcome.rolledBack && outcome.toast) {
      setNote(outcome.toast);
      pushToast(outcome.toast);
      return false;
    }
    // The line in the ticket and the count on the tile already show the add. Only screen readers hear it.
    setAnnounce(`${product.name} נוסף לחשבון`);
    return true;
  }

  function lineForPad() {
    return selectedKey && cart.some((line) => line.key === selectedKey) ? selectedKey : cart[cart.length - 1]?.key;
  }

  function pushQtyKey(key: string) {
    setQtyPad((current) => {
      if (key === "back") return current.slice(0, -1);
      if (key === "." || !/^\d$/.test(key)) return current;
      const next = `${current}${key}`.replace(/^0+(?=\d)/, "");
      return next.length > 3 ? current : next;
    });
  }

  function applyQty() {
    const key = lineForPad();
    if (!key) {
      setNote("בוחרים שורה בחשבון, ואז מקלידים כמות.");
      return;
    }
    const qty = Number(qtyPad);
    if (!qtyPad || !Number.isInteger(qty) || qty < 0) {
      setNote("מקלידים כמות.");
      return;
    }
    setQty(key, qty);
    setQtyPad("");
    setPadOpen(false);
  }

  return (
    <>
    <div className="register-frame">
    <div className="register">
      <section aria-label="מוצרים" className="register-panel register-catalog bg-paper ring-1 ring-line">
        <div className="flex shrink-0 items-center gap-2 px-2 pt-2">
          {logo ? (
            <img src={logo} alt="" className="h-9 w-9 shrink-0 rounded-xl object-cover" />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pine text-sm font-bold text-pine-ink">₪</span>
          )}
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (addByQuery(query)) setQuery("");
              }}
              placeholder="חיפוש או מק״ט"
              aria-label="חיפוש מוצר או מק״ט"
              autoComplete="off"
              className="h-11 w-full rounded-xl bg-surface ps-9 pe-2 text-sm ring-1 ring-line"
            />
          </div>
        </div>
        <div className="chip-row flex shrink-0 gap-1.5 overflow-x-auto px-2 pt-2">
          <button type="button" onClick={() => setShelfCat("all")} className={`h-9 shrink-0 rounded-full px-3 text-xs font-semibold ${activeCat === "all" ? "bg-pine text-pine-ink" : ""}`}>
            הכל
          </button>
          {shelfCategories.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => setShelfCat(category.id)}
              className={`h-9 shrink-0 rounded-full px-3 text-xs font-semibold ${activeCat === category.id ? "bg-pine text-pine-ink" : ""}`}
            >
              {category.name}
            </button>
          ))}
        </div>
        <ShelfGrid
          products={shelfProducts}
          empty={query.trim() ? "אין מוצר בשם הזה במדף." : "אין מוצרים במדף. במוצרים בוחרים מדף עליון."}
          qtyByProduct={qtyByProduct}
          onAdd={(product) => {
            if (needsPicker(product)) {
              setConfig({ product, variantId: null });
              return;
            }
            tryAdd(product);
          }}
        />
        <div className="promo-shelf shrink-0 border-t border-line px-2 py-2">
          <p className="mb-1.5 text-xs font-semibold">מבצעים</p>
          {livePromos.length === 0 ? (
            <p className="text-xs text-muted">אין מבצעים פעילים עכשיו.</p>
          ) : (
            <div className="promo-strip pb-0.5">
              {livePromos.map((promo) => (
                <button
                  key={promo.id}
                  type="button"
                  onClick={() => setOffer(promo)}
                  className="promo-card flex flex-col justify-between rounded-2xl p-2.5 text-start ring-1 ring-line"
                >
                  <span className="promo-badge relative z-[1]">מבצע</span>
                  <span className="relative z-[1] line-clamp-1 min-w-0 text-sm font-semibold leading-tight text-pine">{promoHeadline(promo)}</span>
                  <span className="relative z-[1] line-clamp-1 min-w-0 text-xs">{promo.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <section aria-label="חשבון נוכחי" className="register-panel register-ticket bg-surface ring-1 ring-line">
        <p className="sr-only" role="status" aria-live="polite">{announce}</p>
        <header className="flex shrink-0 items-center gap-2 px-2.5 pt-2">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold leading-tight">{businessName}</h1>
            <p className="truncate text-xs text-muted">
              {dateLabel}
              {user ? ` · ${user.name}` : ""}
              {registerLine ? ` · ${registerLine}` : ""}
              {count > 0 ? ` · ${count}` : ""}
            </p>
          </div>
          <SyncIndicator />
        </header>
        <div className="ticket-tools grid shrink-0 grid-cols-5 gap-1 px-2 pt-2" role="toolbar" aria-label="פעולות קופה">
          <button
            type="button"
            disabled={!cart.length || held.length >= 5}
            onClick={() => {
              if (!holdCart()) setNote(held.length >= 5 ? "אפשר להקפיא עד 5 חשבונות." : "אין מה להקפיא.");
            }}
            className="ticket-tool disabled:opacity-40"
          >
            <Pause className="size-4 shrink-0" aria-hidden="true" />
            <span>הקפאה {held.length}/5</span>
          </button>
          <button type="button" onClick={() => void drawer()} className="ticket-tool">
            <Wallet className="size-4 shrink-0" aria-hidden="true" />
            <span>פתיחת מגירה</span>
          </button>
          <button type="button" onClick={() => setCashOpen(true)} className="ticket-tool">
            <Banknote className="size-4 shrink-0" aria-hidden="true" />
            <span>תנועת מזומן</span>
          </button>
          <button type="button" onClick={lastReceipt} className="ticket-tool">
            <Printer className="size-4 shrink-0" aria-hidden="true" />
            <span>קבלה אחרונה</span>
          </button>
          <button type="button" onClick={() => setPadOpen(true)} className="ticket-tool ticket-tool-accent">
            <Calculator className="size-4 shrink-0" aria-hidden="true" />
            <span>כמות / מחיר</span>
          </button>
        </div>
        {note ? <p className="shrink-0 truncate px-2 pt-1 text-xs text-muted">{note}</p> : null}
        {phoneOrders.length > 0 ? (
          <Link to="/kitchen" className="mx-2 mt-2 flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-pine-soft text-sm font-semibold text-pine">
            <Smartphone className="size-4" />
            {phoneNew ? `${phoneNew} הזמנות חדשות מהנייד` : `${phoneOrders.length} הזמנות מהנייד פתוחות`}
          </Link>
        ) : null}
        {incoming.length > 0 ? (
          <div className="flex shrink-0 gap-2 overflow-x-auto px-2 pt-2">
            {incoming.map((sale) => (
              <button
                key={sale.id}
                type="button"
                onClick={() => markKiosk(sale.id, "done")}
                className="h-12 shrink-0 rounded-full bg-copper-soft px-3 text-xs font-medium text-copper"
              >
                קיוסק {sale.number} · {formatILS(sale.amountDue)} · טופל
              </button>
            ))}
          </div>
        ) : null}
        {held.length > 0 ? (
          <div className="flex shrink-0 gap-2 overflow-x-auto px-2 pt-2">
            {held.map((order, index) => (
              <button
                key={order.id}
                type="button"
                onClick={() => resumeHeld(order.id)}
                className="h-12 shrink-0 rounded-full bg-pine-soft px-3 text-xs font-medium text-pine"
              >
                מוקפא {index + 1} · {formatILS(pricedOrPlain(order.lines, products, promos, order.discount, vatRate).total)}
              </button>
            ))}
          </div>
        ) : null}
        <ul className="scroll-pane min-h-0 flex-1 px-2 py-1" aria-label="שורות החשבון">
          {cart.length === 0 ? (
            <li className="py-6 text-center text-sm text-muted">החשבון ריק. בוחרים מוצר מהמדף, או לוחצים «כמות / מחיר» לסכום חופשי.</li>
          ) : (
            cart.map((line) => (
              <li key={line.key} className="cart-pop">
                <SwipeLine label={line.name} selected={selectedKey === line.key} onSelect={() => setSelectedKey(line.key)} onDelete={() => dropLine(line.key)}>
                  <span className="min-w-0 flex-1 basis-24 truncate text-sm font-medium">{line.name}</span>
                  <span className="text-sm font-semibold tabular-nums">{formatILS(roundMoney(line.unitPrice * line.qty))}</span>
                  <span className="ms-auto flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`הפחתת ${line.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setQty(line.key, line.qty - 1);
                      }}
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-surface ring-1 ring-line"
                    >
                      <Minus className="size-4" />
                    </button>
                    <span className="w-6 text-center text-base font-semibold tabular-nums" aria-label={`כמות ${line.qty}`}>{line.qty}</span>
                    <button
                      type="button"
                      aria-label={`הוספת ${line.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setQty(line.key, line.qty + 1);
                      }}
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-surface ring-1 ring-line"
                    >
                      <Plus className="size-4" />
                    </button>
                  </span>
                </SwipeLine>
              </li>
            ))
          )}
        </ul>
        <div className="shrink-0 space-y-1 border-t border-line px-2 py-2">
          <div className="flex items-center gap-2 overflow-x-auto" role="group" aria-label="הנחה על כל החשבון">
            <span className="shrink-0 text-sm text-muted" aria-hidden="true">הנחה</span>
            {[5, 10, 15].map((percent) => {
              const active = discount?.kind === "percent" && discount.value === percent;
              return (
                <button
                  key={percent}
                  type="button"
                  aria-pressed={active}
                  disabled={!cart.length}
                  onClick={() => setDiscount(active ? null : { kind: "percent", value: percent })}
                  className={`h-12 min-w-14 shrink-0 rounded-full px-3 text-sm font-semibold disabled:opacity-40 ${active ? "bg-copper text-pine-ink" : "bg-copper-soft text-[#9d174d]"}`}
                >
                  {percent}%
                </button>
              );
            })}
          </div>
          {totals.promoAmount > 0 || totals.discountAmount > 0 ? (
            <div className="space-y-0.5 text-xs">
              {totals.promoAmount > 0 ? (
                <div className="deal-in">
                  <PromoRows totals={totals} />
                </div>
              ) : null}
              <ManualDiscount discount={discount} amount={totals.discountAmount} />
            </div>
          ) : null}
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted">לתשלום · מע״מ {vatRate}%</span>
            <LiveTotal key={totals.total} value={totals.total} className="total-pop text-2xl font-semibold tabular-nums text-copper" />
          </div>
          <button
            type="button"
            onClick={() => setPayOpen(true)}
            disabled={!cart.length || totals.total <= 0}
            className="h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40"
          >
            תשלום
          </button>
        </div>
      </section>
    </div>
    </div>
    {padOpen ? (
      <Overlay title={padMode === "qty" ? "כמות" : "מחיר ידני"} onClose={() => setPadOpen(false)}>
        <div className="mb-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setPadMode("price")} className={`h-10 rounded-xl text-sm font-semibold ${padMode === "price" ? "bg-pine text-pine-ink" : "bg-paper ring-1 ring-line"}`}>
            מחיר
          </button>
          <button type="button" onClick={() => setPadMode("qty")} className={`h-10 rounded-xl text-sm font-semibold ${padMode === "qty" ? "bg-pine text-pine-ink" : "bg-paper ring-1 ring-line"}`}>
            כמות
          </button>
        </div>
        <p className="text-center text-3xl font-semibold tabular-nums" dir="ltr">
          {padMode === "qty" ? qtyPad || "0" : pad === "" ? "0.00" : pad}
        </p>
        <div className="mt-3">
          <Numpad onKey={padMode === "qty" ? pushQtyKey : (key) => setPad((current) => pushMoneyKey(current, key))} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {padMode === "qty" ? (
            <button type="button" onClick={applyQty} className="h-12 rounded-xl bg-pine text-sm font-semibold text-pine-ink">
              עדכון כמות
            </button>
          ) : (
            <button type="button" onClick={addAmount} className="h-12 rounded-xl bg-pine text-sm font-semibold text-pine-ink">
              הוסף
            </button>
          )}
          <button
            type="button"
            onClick={deleteLine}
            disabled={!cart.length}
            className="flex h-12 items-center justify-center gap-1 rounded-xl bg-copper-soft text-sm font-semibold text-copper disabled:opacity-40"
          >
            <Trash2 className="size-4 shrink-0" />
            מחק שורה
          </button>
        </div>
      </Overlay>
    ) : null}
    {payOpen ? (
      <PaySheet
        key={paySeed?.code ?? "pay"}
        seed={paySeed}
        onClose={() => {
          setPayOpen(false);
          setPaySeed(null);
        }}
        onDone={(sale) => {
          setPayOpen(false);
          setPaySeed(null);
          setDone(sale);
        }}
      />
    ) : null}
    {done ? <DoneSheet sale={done} onClose={() => setDone(null)} /> : null}
    {config ? (
      <OptionSheet
        key={`${config.product.id}-${config.variantId ?? ""}-${config.qty ?? 1}`}
        product={config.product}
        presetVariantId={config.variantId}
        initialQty={config.qty ?? 1}
        taken={(variantId) =>
          cart
            .filter((line) => line.productId === config.product.id && (line.variantId ?? null) === variantId)
            .reduce((sum, line) => sum + line.qty, 0)
        }
        onClose={() => setConfig(null)}
        onAdd={(line) => {
          if (!addCartLine(line)) setNote(`${config.product.name} אזל מהמלאי.`);
          else setConfig(null);
        }}
      />
    ) : null}
    {offer ? (
      <PromoSheet
        promo={offer}
        products={products}
        categories={categories}
        onClose={() => setOffer(null)}
        onAdd={(product, qty) => {
          if (needsPicker(product)) {
            setOffer(null);
            setConfig({ product, variantId: null, qty });
            return;
          }
          const line = buildConfiguredLine({ product, picks: [], qty });
          if (!line || !addCartLine(line)) setNote(`${product.name} אזל מהמלאי.`);
        }}
        onDone={() => setOffer(null)}
      />
    ) : null}
    {cashOpen ? <CashSheet onClose={() => setCashOpen(false)} /> : null}
    </>
  );
}

function ShelfGrid({
  products,
  empty,
  qtyByProduct,
  onAdd,
}: {
  products: Product[];
  empty: string;
  qtyByProduct: Map<string, number>;
  onAdd: (product: Product) => void;
}) {
  return (
    <div className="scroll-pane min-h-0 flex-1 p-2">
      {products.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted">{empty}</p>
      ) : (
        <div className="product-grid">
          {products.map((product) => (
            <ShelfTile key={product.id} product={product} qty={qtyByProduct.get(product.id) ?? 0} onAdd={() => onAdd(product)} />
          ))}
        </div>
      )}
    </div>
  );
}

function PromoSheet({
  promo,
  products,
  categories,
  onClose,
  onAdd,
  onDone,
}: {
  promo: Promo;
  products: Product[];
  categories: Category[];
  onClose: () => void;
  onAdd: (product: Product, qty: number) => void;
  onDone: () => void;
}) {
  const plan = promoPlan(promo);
  const categoryName = categories.find((category) => category.id === ("categoryId" in plan && plan.mode === "choose" ? plan.categoryId : promo.categoryId))?.name;
  const choices = plan.mode === "choose" ? products.filter((product) => product.active && product.categoryId === plan.categoryId) : [];
  const rows =
    plan.mode === "set"
      ? plan.items.flatMap((item) => {
          const product = products.find((entry) => entry.id === item.productId);
          return product ? [{ product, qty: item.qty }] : [];
        })
      : [];

  return (
    <Overlay title={promoHeadline(promo)} onClose={onClose}>
      <p className="text-base font-semibold">{promo.name}</p>
      {categoryName ? <p className="mt-1 text-sm text-muted">קטגוריה · {categoryName}</p> : null}
      {plan.mode === "info" ? <p className="mt-3 text-sm">{plan.detail}</p> : null}
      {plan.mode === "set" ? (
        <ul className="mt-3 space-y-2">
          {rows.map((row) => (
            <li key={row.product.id} className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-3 py-2 ring-1 ring-line">
              <span className="min-w-0">
                <span className="block truncate font-medium">{row.product.name}</span>
                <span className="text-sm text-muted">× {row.qty}</span>
              </span>
              <button type="button" onClick={() => onAdd(row.product, row.qty)} className="h-12 shrink-0 rounded-xl bg-pine px-3 text-sm font-semibold text-pine-ink">
                הוספה
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {plan.mode === "choose" ? (
        <ul className="mt-3 space-y-2">
          {choices.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                onClick={() => {
                  onAdd(product, plan.qty);
                  for (const item of plan.extra) {
                    const reward = products.find((entry) => entry.id === item.productId && entry.active);
                    if (reward) onAdd(reward, item.qty);
                  }
                }}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl bg-paper px-3 text-start ring-1 ring-line"
              >
                <span className="min-w-0 truncate">{product.name}</span>
                <span className="shrink-0 text-sm text-pine">הוספה × {plan.qty}</span>
              </button>
            </li>
          ))}
          {choices.length === 0 ? <li className="text-sm text-muted">אין מוצרים פעילים בקטגוריה.</li> : null}
        </ul>
      ) : null}
      {plan.mode === "set" && rows.length ? (
        <button
          type="button"
          onClick={() => {
            for (const row of rows) onAdd(row.product, row.qty);
            onDone();
          }}
          className="mt-4 h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink"
        >
          הוספת המבצע לסל
        </button>
      ) : null}
      {plan.mode === "choose" && plan.extra.length ? (
        <div className="mt-4 space-y-2">
          <p className="text-sm text-muted">ובנוסף</p>
          {plan.extra.map((item) => {
            const product = products.find((entry) => entry.id === item.productId);
            if (!product) return null;
            return (
              <button key={item.productId} type="button" onClick={() => onAdd(product, item.qty)} className="flex h-12 w-full items-center justify-between rounded-xl bg-paper px-3 ring-1 ring-line">
                <span>{product.name}</span>
                <span className="text-sm text-pine">× {item.qty}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </Overlay>
  );
}
