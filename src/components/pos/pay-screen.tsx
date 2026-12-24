import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Banknote, ChevronRight, CreditCard, IdCard, Smartphone, Ticket } from "lucide-react";
import { InvoiceCustomerFields, SeriesWaitingNotice } from "@/components/pos/invoice-customer";
import { Numpad } from "@/components/pos/numpad";
import { PayRing } from "@/components/pos/pay-ring";
import { Overlay } from "@/components/pos/sheet";
import { ManualDiscount, PromoRows, ReceiptEdge } from "@/components/pos/ticket-rows";
import { useDialog } from "@/components/pos/use-dialog";
import { creditBlocker, findCredit, normalizeCreditCode, selectCredits } from "@/lib/pos/credits";
import { setCustomerPhase } from "@/lib/pos/customer-display";
import { formatILS, moneyFromPad, pushMoneyKey, roundCash, roundMoney } from "@/lib/pos/money";
import { leavePay, tenderWarning } from "@/lib/pos/pay-guard";
import { usePayMode } from "@/lib/pos/pay-mode";
import { pricedOrPlain } from "@/lib/pos/promo";
import { invoiceBlocker, isWeekLocked, usePos } from "@/lib/pos/store";
import { foldTenders, previewTender, remainingExact, type TenderInput } from "@/lib/pos/tender";
import { chargeTerminal, deviceLabel, isSafeIpv4, MAX_PAYMENTS, paymentPlan } from "@/lib/pos/terminal";
import { METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod, type Sale, type TerminalKind } from "@/lib/pos/types";

const METHOD_ICON = {
  cash: Banknote,
  card: CreditCard,
  club: IdCard,
  bit: Smartphone,
  paybox: Smartphone,
  transfer: ArrowLeftRight,
  voucher: Ticket,
} as const;

/** Payment takes the place of the products. The ticket stays beside it, read only. */
export function PayScreen({ onClose, onDone, seed }: { onClose: () => void; onDone: (sale: Sale) => void; seed?: { code: string } | null }) {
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
  const [ask, setAsk] = useState<"leave" | "drop" | null>(null);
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

  const cardBusy = phase === "wait" || phase === "ok";
  const started = inputs.length > 0 || cardBusy;

  useEffect(() => {
    usePayMode.setState({ open: true, started });
  }, [started]);

  useEffect(() => () => usePayMode.setState({ open: false, started: false }), []);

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

  function goBack() {
    const move = leavePay({ busy: cardBusy, taken: inputs.length });
    if (move === "leave") onClose();
    else if (move === "ask") setAsk("leave");
  }

  function dropLast() {
    setInputs((current) => current.slice(0, -1));
    setAsk(null);
  }

  const frame = useDialog<HTMLDivElement>(goBack);
  const paid = remaining <= 0.001;
  const choosing = !paid && !seriesBlocked;
  const isCard = method === "card" || method === "club";
  const change = draft?.change ?? 0;
  const short = roundMoney((method === "cash" ? cashDue : remaining) - slice);
  const result = !draft ? { label: slice > remaining ? "יותר מהיתרה" : "יישאר לתשלום", value: Math.abs(short) } : draftCloses ? { label: method === "cash" ? "עודף ללקוח" : "יישאר לתשלום", value: change } : { label: "יישאר לתשלום", value: Math.max(0, short) };
  const main = "min-h-14 w-full rounded-2xl bg-sun px-3 text-xl font-bold text-ink disabled:opacity-45 pay-main";
  const second = "min-h-12 w-full rounded-2xl bg-white/15 px-3 text-sm font-semibold text-white disabled:opacity-45";

  return (
    <>
      <div ref={frame} className="register is-paying outline-none" role="group" aria-label="תשלום">
        {choosing ? (
          <div className="register-rail" role="group" aria-label="אמצעי תשלום">
            {PAYMENT_METHODS.map((item) => {
              const Icon = METHOD_ICON[item];
              const active = method === item;
              return (
                <button
                  key={item}
                  type="button"
                  disabled={cardBusy}
                  data-autofocus={active ? "" : undefined}
                  onClick={() => {
                    setMethod(item);
                    setPhase("idle");
                    setMessage("");
                    setPad("");
                  }}
                  aria-pressed={active}
                  className={`rail-key rail-method disabled:opacity-45 ${active ? "bg-deep text-white" : "bg-surface text-ink"}`}
                >
                  <Icon className="size-6 shrink-0" aria-hidden="true" />
                  <span>{METHOD_LABEL[item]}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        <section className="register-catalog pay-pane" aria-label={METHOD_LABEL[method]}>
          <SeriesWaitingNotice />
          {seriesBlocked ? null : paid ? (
            <p className="m-auto text-2xl font-semibold">החשבון שולם במלואו.</p>
          ) : isCard ? (
            <>
              <div className="pay-board items-center justify-center text-center" aria-live="polite">
                {phase === "idle" ? <CreditCard className="size-16 text-sun" strokeWidth={1.25} aria-hidden="true" /> : <PayRing phase={phase === "ok" ? "ok" : phase === "fail" ? "fail" : "wait"} />}
                <p className="text-lg font-semibold">{phase === "wait" ? "ממתינים לכרטיס" : phase === "ok" ? "אושר" : phase === "fail" ? "החיוב לא עבר" : "מוכן לחיוב"}</p>
                <p className="pay-figure whitespace-nowrap">{formatILS(slice)}</p>
                <p className="text-sm text-white/85">{deviceReady ? `נשלח אל ${endpoint.ip}:${endpoint.port}` : "המנהל מגדיר את כתובת המסוף בהגדרות. אותה כתובת צריכה להיות גם במכשיר עצמו."}</p>
              </div>
              {phase === "fail" ? (
                <div className="flex shrink-0 items-end gap-2 rounded-2xl bg-surface p-3">
                  <label className="block min-w-0 flex-1 text-sm">
                    אם יצא אישור במסוף, רושמים את המספר
                    <input
                      value={manual}
                      onChange={(event) => setManual(event.target.value.replace(/[^\d]/g, "").slice(0, 8))}
                      inputMode="numeric"
                      dir="ltr"
                      className="mt-1 h-12 w-full rounded-xl bg-paper px-3 text-ink ring-1 ring-line tabular-nums"
                    />
                  </label>
                  <button type="button" disabled={manual.trim().length < 4} onClick={recordManual} className="h-12 shrink-0 rounded-xl bg-deep px-4 text-sm font-semibold text-white disabled:opacity-40">
                    רישום האישור
                  </button>
                </div>
              ) : null}
              {tooSmall ? <p className="shake-flash rounded-xl text-center text-sm font-semibold text-copper">כל תשלום צריך להיות לפחות שקל.</p> : null}
              <div className="pay-options grid shrink-0 grid-cols-2 gap-2">
                <div className="grid grid-cols-2 gap-2">
                  {(["android", "pinpad"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      disabled={cardBusy}
                      aria-pressed={device === kind}
                      onClick={() => setDevice(kind)}
                      className={`min-h-16 rounded-2xl text-base font-semibold disabled:opacity-60 ${device === kind ? "bg-pine-soft text-pine ring-3 ring-pine" : "bg-surface"}`}
                    >
                      {deviceLabel(kind)}
                      <span className="mt-0.5 block text-xs font-normal">{ready[kind] ? "מוגדר" : "בלי כתובת"}</span>
                    </button>
                  ))}
                </div>
                <div className="flex min-h-16 items-center justify-between gap-2 rounded-2xl bg-surface px-2">
                  <button type="button" aria-label="פחות תשלומים" disabled={payments <= 1 || cardBusy} onClick={() => setPayments((current) => Math.max(1, current - 1))} className="h-12 w-12 shrink-0 rounded-xl bg-key text-2xl disabled:opacity-40">
                    −
                  </button>
                  <div className="text-center">
                    <p className="text-base font-semibold tabular-nums">{plan.count === 1 ? "חיוב אחד" : `${plan.count} תשלומים`}</p>
                    <p className="text-xs">
                      {plan.count === 1 ? "בלי פריסה" : plan.first === plan.rest ? `${formatILS(plan.rest)} כל תשלום` : `ראשון ${formatILS(plan.first)} · ואז ${formatILS(plan.rest)}`}
                    </p>
                  </div>
                  <button type="button" aria-label="עוד תשלומים" disabled={payments >= MAX_PAYMENTS || cardBusy} onClick={() => setPayments((current) => Math.min(MAX_PAYMENTS, current + 1))} className="h-12 w-12 shrink-0 rounded-xl bg-key text-2xl disabled:opacity-40">
                    +
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="pay-board pay-board-split">
                <div>
                  <p className="text-base">{method === "cash" ? "התקבל" : "סכום לחיוב"}</p>
                  <p className="pay-given whitespace-nowrap">{formatILS(slice)}</p>
                </div>
                <div className="text-end text-sun" aria-live="polite">
                  <p className="text-base font-semibold">{result.label}</p>
                  <p className="pay-figure whitespace-nowrap">{formatILS(result.value)}</p>
                </div>
              </div>
              {method === "cash" ? (
                <div className="grid shrink-0 grid-cols-5 gap-2">
                  {[null, 20, 50, 100, 200].map((bill) => {
                    const value = bill === null ? "" : String(bill);
                    const on = pad === value;
                    return (
                      <button key={value} type="button" aria-pressed={on} onClick={() => setPad(value)} className={`pay-bill rounded-xl font-bold ${on ? "bg-deep text-white" : "bg-surface"}`}>
                        {bill ?? "מדויק"}
                      </button>
                    );
                  })}
                </div>
              ) : method === "voucher" ? (
                <label className="flex shrink-0 items-center gap-3 text-base font-semibold">
                  קוד שובר
                  <input value={voucherCode} onChange={(event) => setVoucherCode(event.target.value.toUpperCase())} dir="ltr" className="h-12 min-w-0 flex-1 rounded-xl bg-surface px-3 tabular-nums" />
                </label>
              ) : (
                <p className="shrink-0 text-sm">מאשרים רק אחרי שרואים שהתשלום ב{METHOD_LABEL[method]} התקבל.</p>
              )}
              <div className="pay-keys">
                <Numpad onKey={(key) => setPad((current) => pushMoneyKey(current, key))} />
              </div>
            </>
          )}
        </section>

        <section aria-label="החשבון לתשלום" className="register-ticket">
          <div className="receipt">
            <div className="receipt-paper">
              <button type="button" onClick={goBack} disabled={cardBusy} className="flex min-h-12 shrink-0 items-center justify-center gap-1 rounded-xl bg-key text-base font-semibold disabled:opacity-45">
                <ChevronRight className="size-5" aria-hidden="true" />
                חזרה לחשבון
              </button>
              <div className="receipt-body scroll-pane">
                <ul className="receipt-lines" aria-label="שורות החשבון">
                  {cart.map((line) => (
                    <li key={line.key} className="flex min-h-11 items-center justify-between gap-3 border-b border-line text-base">
                      <span className="min-w-0 truncate">
                        {line.name} × {line.qty}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{formatILS(roundMoney(line.unitPrice * line.qty))}</span>
                    </li>
                  ))}
                </ul>
                <InvoiceCustomerFields net={totals.net} />
              </div>
              <div className="receipt-lines shrink-0 space-y-0.5 text-sm">
                <PromoRows totals={totals} />
                <ManualDiscount discount={discount} amount={totals.discountAmount} />
              </div>
              {taken.length ? (
                <ul className="shrink-0" aria-label="תשלומים שנקלטו">
                  {taken.map((line, index) => (
                    <li key={`${line.method}-${index}`} className="flex items-center gap-2 text-base font-semibold">
                      <span className="min-w-0 flex-1">
                        שולם ב{METHOD_LABEL[line.method]}
                        {line.change > 0 ? ` · עודף ${formatILS(line.change)}` : ""}
                      </span>
                      <span className="tabular-nums">{formatILS(line.amount)}</span>
                      {index === taken.length - 1 && !paid && !cardBusy ? (
                        <button type="button" onClick={() => (tenderWarning(inputs.slice(-1)) ? setAsk("drop") : dropLast())} className="min-h-11 rounded-xl px-2 text-sm text-copper">
                          הסרה
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <ReceiptEdge />
          </div>
          <div className="ticket-sum">
            <span>
              <span className="block text-base font-medium">{taken.length ? "יתרה לתשלום" : "לתשלום"}</span>
              <span className="block text-xs">כולל מע״מ {settings.vatRate}%</span>
            </span>
            <span key={shake} className={`ticket-total ${shake ? "shake-flash rounded-xl" : ""}`}>
              {formatILS(remaining)}
            </span>
          </div>
          {message ? (
            <p role="alert" className="rounded-xl bg-copper-soft px-3 py-2 text-center text-sm font-semibold text-deal">
              {message}
            </p>
          ) : null}
          {seriesBlocked ? null : paid ? (
            <button type="button" onClick={() => closeWith(inputs)} className={main}>
              סיום
            </button>
          ) : isCard ? (
            <>
              {phase === "ok" ? (
                <p className="py-4 text-center text-xl font-bold text-white">אושר</p>
              ) : phase === "wait" ? (
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current?.abort();
                    abortRef.current = null;
                    setPhase("idle");
                  }}
                  className="pay-main min-h-14 w-full rounded-2xl bg-surface px-3 text-xl font-bold text-copper"
                >
                  ביטול החיוב
                </button>
              ) : (
                <button type="button" disabled={!deviceReady || tooSmall || !draft} onClick={() => void sendToTerminal()} className={main}>
                  שליחה ל{deviceLabel(device)}
                </button>
              )}
              {cardBusy ? null : (
                <button type="button" disabled={!draft} onClick={() => pushDraft()} className={second}>
                  {draftCloses ? "סגירה בלי מסוף" : "הוספת הסכום בלי מסוף"}
                </button>
              )}
            </>
          ) : (
            <button type="button" disabled={!draft} onClick={() => pushDraft()} className={main}>
              {method === "cash" ? (draftCloses ? "אישור ופתיחת מגירה" : `הוספת ${formatILS(slice)} במזומן`) : draftCloses ? `סיום ב${METHOD_LABEL[method]}` : `הוספת ${METHOD_LABEL[method]}`}
            </button>
          )}
        </section>
      </div>
      {ask ? (
        <Overlay title={ask === "drop" ? "להסיר את התשלום?" : "לחזור לחשבון?"} onClose={() => setAsk(null)} dismissOnBackdrop={false}>
          <p className="text-base text-pretty">
            {ask === "drop"
              ? `התשלום האחרון, ${formatILS(taken[taken.length - 1]?.amount ?? 0)}, יימחק מהקופה.`
              : `כבר נקלטו ${formatILS(roundMoney(totals.total - remaining))}. חזרה לחשבון תמחק את התשלום הזה מהקופה.`}
          </p>
          {tenderWarning(ask === "drop" ? inputs.slice(-1) : inputs) ? <p className="mt-2 text-base font-semibold text-copper">החיוב בכרטיס כבר אושר. צריך לבטל אותו גם במסוף.</p> : null}
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" data-autofocus onClick={() => setAsk(null)} className="min-h-14 rounded-2xl bg-pine text-base font-semibold text-pine-ink">
              המשך תשלום
            </button>
            <button type="button" onClick={() => (ask === "drop" ? dropLast() : onClose())} className="min-h-14 rounded-2xl bg-surface text-base font-semibold text-copper ring-1 ring-copper">
              {ask === "drop" ? "הסרה" : "מחיקה וחזרה"}
            </button>
          </div>
        </Overlay>
      ) : null}
    </>
  );
}
