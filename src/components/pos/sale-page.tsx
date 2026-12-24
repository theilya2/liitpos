import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Banknote, ChevronDown, ChevronUp, Minus, Plus, Printer, Search, Smartphone, Trash2, Wallet } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useOpenPreOrders } from "@/components/pos/use-preorders";
import { CashSheet } from "@/components/pos/cash-sheet";
import { Numpad } from "@/components/pos/numpad";
import { OptionSheet } from "@/components/pos/option-sheet";
import { ReceiptView } from "@/components/pos/receipt";
import { SendReceipt } from "@/components/pos/send-sms";
import { lookupCredit, selectCredits } from "@/lib/pos/credits";
import { categoryTint } from "@/lib/pos/category-tint";
import { scanInPay } from "@/lib/pos/pay-guard";
import { usePayMode } from "@/lib/pos/pay-mode";
import { setCustomerPhase } from "@/lib/pos/customer-display";
import { receiptDeliveryOf, saleHasCash } from "@/lib/pos/printer";
import { confirmReceipt, deliverPrint, pulseDrawer, sendKitchenTickets } from "@/lib/pos/receipt-io";
import { formatILS, moneyFromPad, pushMoneyKey, roundMoney } from "@/lib/pos/money";
import { SyncIndicator } from "@/components/pos/cloud-bar";
import { flyChip, LiveTotal, PayBurst } from "@/components/pos/motion";
import { PayScreen } from "@/components/pos/pay-screen";
import { Overlay } from "@/components/pos/sheet";
import { ManualDiscount, PromoRows, ReceiptEdge } from "@/components/pos/ticket-rows";
import { pushToast } from "@/components/pos/toasts";
import { useWide } from "@/components/pos/use-wide";
import { optimisticApply, removeForUndo } from "@/lib/pos/motion-cart";
import { buildConfiguredLine, findByCode, mustChoose, needsPicker, shelfPrice } from "@/lib/pos/options";
import { pricedOrPlain, promoHeadline, promoOpen, promoPlan, selectPromos } from "@/lib/pos/promo";
import { expandTopShelf, selectTopShelf } from "@/lib/pos/shelves";
import { registerCaption } from "@/lib/pos/register";
import { documentHeading } from "@/lib/pos/invoice";
import { currentUser, usePos } from "@/lib/pos/store";
import type { Category, Product, Promo, Sale } from "@/lib/pos/types";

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
          <button type="button" data-autofocus onClick={onClose} className="min-h-16 w-full rounded-2xl bg-sun px-3 text-xl font-bold text-ink">
            מכירה חדשה
          </button>
        </>
      }
    >
      <PayBurst />
      <p className="mb-3 text-center text-lg font-semibold text-pine">התשלום נקלט</p>
      {sale.change > 0 ? (
        <p className="mb-3 flex flex-col items-center rounded-2xl bg-deep px-4 py-4 text-sun">
          <span className="text-base font-semibold">עודף ללקוח</span>
          <span className="text-6xl font-bold leading-tight tabular-nums">{formatILS(sale.change)}</span>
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

function SwipeLine({ label, selected, onSelect, onDelete, children }: { label: string; selected: boolean; onSelect: () => void; onDelete: () => void; children: ReactNode }) {
  const origin = useRef<number | null>(null);
  const [shift, setShift] = useState(0);
  return (
    <div className="relative overflow-hidden border-b border-line">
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
        className={`relative flex w-full flex-wrap items-center gap-2 px-1 py-2 text-start ${selected ? "bg-pine-soft" : "bg-surface"}`}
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

function ShelfTile({ product, qty, tint, onAdd }: { product: Product; qty: number; tint: string; onAdd: () => void }) {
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
      style={{ backgroundColor: tint }}
      className={`product-card disabled:opacity-60 ${qty > 0 ? "is-picked" : ""}`}
    >
      {product.image ? <img src={product.image} alt="" className="product-photo" /> : null}
      <span className="product-text">
        <span className={product.image ? "product-name" : "product-name product-name-big"}>{product.name}</span>
        <span className="product-price">{priced.from ? `מ־${formatILS(priced.amount)}` : formatILS(priced.amount)}</span>
      </span>
      {qty > 0 ? (
        <span className="product-qty" aria-label={`${qty} בחשבון`}>
          {qty}
        </span>
      ) : null}
      {out ? <span className="absolute inset-x-0 bottom-0 bg-ink py-1 text-center text-xs font-semibold text-white">אזל במלאי</span> : null}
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
  const [menu, setMenu] = useState<"discount" | "more" | null>(null);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const wide = useWide();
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
  const promoTab = shelfCat === "promo" && !query.trim();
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
      const pay = usePayMode.getState();
      if (scanInPay({ paying: pay.open, credit: Boolean(scanned.credit), started: pay.started }) === "refuse") {
        pushToast(scanned.credit ? "כבר התחיל תשלום. בוחרים «שובר» ומקלידים את הקוד." : "חוזרים לחשבון כדי להוסיף מוצר.");
        return true;
      }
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
      } else if (event.key === "F2" && count > 0 && totals.total > 0) {
        event.preventDefault();
        setPayOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, lastReceipt, count, totals.total]);

  useEffect(() => {
    if (done) setCustomerPhase({ mode: "thanks", saleId: done.id });
    else if (!payOpen) setCustomerPhase({ mode: "selling" });
  }, [done, payOpen]);

  useEffect(() => () => setCustomerPhase({ mode: "selling" }), []);

  useEffect(() => setSlot(wide ? document.getElementById("sale-search") : null), [wide]);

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

  function pay() {
    setMenu(null);
    setPadOpen(false);
    setPayOpen(true);
  }

  const total = <LiveTotal key={totals.total} value={totals.total} className="ticket-total" />;
  const search = (
    <div className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2" aria-hidden="true" />
      <input
        value={query}
        disabled={payOpen}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (addByQuery(query)) setQuery("");
        }}
        placeholder="חיפוש או מק״ט"
        aria-label="חיפוש מוצר או מק״ט"
        autoComplete="off"
        className="sale-search h-11 w-full rounded-xl ps-10 pe-3 text-base"
      />
    </div>
  );
  const rail = [{ id: "all", name: "הכל" }, ...shelfCategories, ...(livePromos.length ? [{ id: "promo", name: "מבצעים" }] : [])];

  return (
    <>
    {slot ? createPortal(search, slot) : null}
    <div className="register-frame">
    {payOpen ? (
      <PayScreen
        key={paySeed?.code ?? "pay"}
        seed={paySeed}
        onClose={() => {
          setPayOpen(false);
          setPaySeed(null);
        }}
        onDone={(sale) => {
          setPayOpen(false);
          setPaySeed(null);
          setTicketOpen(false);
          setDone(sale);
        }}
      />
    ) : (
    <div className={`register ${ticketOpen ? "is-ticket" : ""}`}>
      <div className="register-rail" role="group" aria-label="קטגוריות">
        {rail.map((item) => {
          const on = !query.trim() && (item.id === "promo" ? promoTab : !promoTab && activeCat === item.id);
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setShelfCat(item.id);
                setQuery("");
              }}
              style={on ? undefined : { backgroundColor: item.id === "promo" ? "#f9bbd3" : categoryTint(categories, item.id) }}
              className={`rail-key ${on ? "bg-deep text-white" : "text-ink"}`}
            >
              {item.name}
            </button>
          );
        })}
      </div>
      <section aria-label="מוצרים" className="register-catalog">
        {wide ? null : (
          <div className="flex shrink-0 items-center gap-2">
            {search}
            <SyncIndicator />
          </div>
        )}
        {promoTab ? (
          <div className="scroll-pane min-h-0 flex-1 space-y-2.5">
            {livePromos.map((promo) => (
              <button key={promo.id} type="button" onClick={() => setOffer(promo)} className="flex w-full items-center justify-between gap-4 rounded-2xl bg-[#f9bbd3] px-5 py-4 text-start">
                <span className="min-w-0">
                  <span className="block text-3xl font-bold leading-tight">{promoHeadline(promo)}</span>
                  <span className="block text-base">{promo.name}</span>
                </span>
                <span className="shrink-0 rounded-xl bg-deep px-4 py-3 text-base font-semibold text-white">בחירה</span>
              </button>
            ))}
          </div>
        ) : (
          <ShelfGrid
            products={shelfProducts}
            categories={categories}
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
        )}
        <div className="ticket-bar">
          <button type="button" onClick={() => setTicketOpen(true)} className="flex min-h-14 min-w-0 flex-1 items-center gap-2 text-start">
            <ChevronUp className="size-6 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-sm">החשבון · {count === 1 ? "פריט אחד" : `${count} פריטים`}</span>
              <span className="block text-2xl font-bold leading-tight tabular-nums">{formatILS(totals.total)}</span>
            </span>
          </button>
          <button type="button" onClick={pay} disabled={!cart.length || totals.total <= 0} className="min-h-14 w-36 shrink-0 rounded-2xl bg-sun text-xl font-bold text-ink disabled:opacity-45">
            תשלום
          </button>
        </div>
      </section>

      <section aria-label="חשבון נוכחי" className="register-ticket">
        <p className="sr-only" role="status" aria-live="polite">{announce}</p>
        <div className="receipt">
        <div className="receipt-paper">
        <header className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => setTicketOpen(false)} aria-label="חזרה למוצרים" className="ticket-close h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-key">
            <ChevronDown className="size-6" aria-hidden="true" />
          </button>
          {logo ? <img src={logo} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : null}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold leading-tight">{businessName}</h1>
            <p className="truncate text-xs text-muted">
              {count > 0 ? `${count === 1 ? "פריט אחד" : `${count} פריטים`} · ` : ""}
              {dateLabel}
              {user ? ` · ${user.name}` : ""}
              {registerLine ? ` · ${registerLine}` : ""}
            </p>
          </div>
          {wide ? <SyncIndicator /> : null}
        </header>
        <div className="ticket-tools" role="toolbar" aria-label="פעולות חשבון">
          <button
            type="button"
            disabled={!cart.length || held.length >= 5}
            onClick={() => {
              if (!holdCart()) setNote(held.length >= 5 ? "אפשר להקפיא עד 5 חשבונות." : "אין מה להקפיא.");
              else setTicketOpen(false);
            }}
            className="ticket-tool disabled:opacity-45"
          >
            {held.length ? `הקפאה ${held.length}/5` : "הקפאה"}
          </button>
          <button type="button" onClick={() => setPadOpen(true)} className="ticket-tool">
            סכום / כמות
          </button>
          <button type="button" disabled={!cart.length} onClick={() => setMenu("discount")} className={`ticket-tool disabled:opacity-45 ${discount ? "is-deal" : ""}`}>
            {discount?.kind === "percent" ? `הנחה ${discount.value}%` : "הנחה"}
          </button>
          <button type="button" onClick={() => setMenu("more")} className="ticket-tool">
            עוד
          </button>
        </div>
        {note ? <p role="status" className="shrink-0 text-sm font-medium text-deal">{note}</p> : null}
        {phoneOrders.length > 0 ? (
          <Link to="/kitchen" className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-pine-soft text-sm font-semibold text-pine">
            <Smartphone className="size-4" />
            {phoneNew ? `${phoneNew} הזמנות חדשות מהנייד` : `${phoneOrders.length} הזמנות מהנייד פתוחות`}
          </Link>
        ) : null}
        {incoming.length > 0 ? (
          <div className="flex shrink-0 gap-2 overflow-x-auto">
            {incoming.map((sale) => (
              <button
                key={sale.id}
                type="button"
                onClick={() => markKiosk(sale.id, "done")}
                className="h-12 shrink-0 rounded-xl bg-copper-soft px-3 text-xs font-medium text-copper"
              >
                קיוסק {sale.number} · {formatILS(sale.amountDue)} · טופל
              </button>
            ))}
          </div>
        ) : null}
        {held.length > 0 ? (
          <div className="flex shrink-0 gap-2 overflow-x-auto">
            {held.map((order, index) => (
              <button
                key={order.id}
                type="button"
                onClick={() => resumeHeld(order.id)}
                className="h-12 shrink-0 rounded-xl bg-sun px-3 text-xs font-semibold text-ink"
              >
                מוקפא {index + 1} · {formatILS(pricedOrPlain(order.lines, products, promos, order.discount, vatRate).total)}
              </button>
            ))}
          </div>
        ) : null}
        <ul className="receipt-body scroll-pane" aria-label="שורות החשבון">
          {cart.length === 0 ? (
            <li className="px-4 py-12 text-center text-lg text-balance">החשבון ריק. בוחרים מוצר או סורקים ברקוד.</li>
          ) : (
            cart.map((line) => (
              <li key={line.key} className="cart-pop">
                <SwipeLine label={line.name} selected={selectedKey === line.key} onSelect={() => setSelectedKey(line.key)} onDelete={() => dropLine(line.key)}>
                  <span className="min-w-0 flex-1 basis-20 text-base font-semibold leading-tight">
                    {line.name}
                    <span className="block text-xs font-normal text-muted tabular-nums">{formatILS(line.unitPrice)} ליחידה</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`הפחתת ${line.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setQty(line.key, line.qty - 1);
                      }}
                      className="flex h-11 w-11 items-center justify-center rounded-xl bg-key"
                    >
                      <Minus className="size-4" />
                    </button>
                    <span className="w-7 text-center text-lg font-bold tabular-nums" aria-label={`כמות ${line.qty}`}>{line.qty}</span>
                    <button
                      type="button"
                      aria-label={`הוספת ${line.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setQty(line.key, line.qty + 1);
                      }}
                      className="flex h-11 w-11 items-center justify-center rounded-xl bg-key"
                    >
                      <Plus className="size-4" />
                    </button>
                  </span>
                  <span className="line-sum">{formatILS(roundMoney(line.unitPrice * line.qty))}</span>
                </SwipeLine>
              </li>
            ))
          )}
        </ul>
        {totals.promoAmount > 0 || totals.discountAmount > 0 ? (
          <div className="shrink-0 space-y-0.5 text-sm">
            <PromoRows totals={totals} />
            <ManualDiscount discount={discount} amount={totals.discountAmount} />
          </div>
        ) : null}
        </div>
        <ReceiptEdge />
        </div>
        <div className="ticket-sum">
          <span>
            <span className="block text-base font-medium">לתשלום</span>
            <span className="block text-xs">כולל מע״מ {vatRate}%</span>
          </span>
          {total}
        </div>
        <button type="button" onClick={pay} disabled={!cart.length || totals.total <= 0} className="pay-main min-h-14 w-full shrink-0 rounded-2xl bg-sun text-2xl font-bold text-ink disabled:opacity-45">
          תשלום
        </button>
      </section>
    </div>
    )}
    </div>
    {menu === "discount" ? (
      <Overlay title="הנחה על כל החשבון" onClose={() => setMenu(null)}>
        <div className="grid grid-cols-4 gap-2">
          {[0, 5, 10, 15].map((percent) => {
            const active = percent ? discount?.kind === "percent" && discount.value === percent : !discount;
            return (
              <button
                key={percent}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setDiscount(percent ? { kind: "percent", value: percent } : null);
                  setMenu(null);
                }}
                className={`min-h-16 rounded-2xl text-xl font-bold ${active ? "bg-deep text-white" : "bg-key text-ink"}`}
              >
                {percent ? `${percent}%` : "בלי"}
              </button>
            );
          })}
        </div>
      </Overlay>
    ) : null}
    {menu === "more" ? (
      <Overlay title="פעולות נוספות" onClose={() => setMenu(null)}>
        <div className="space-y-2">
          {([
            { label: "פתיחת מגירה", hint: "F4", icon: Wallet, run: () => void drawer() },
            { label: "תנועת מזומן", hint: "", icon: Banknote, run: () => setCashOpen(true) },
            { label: "קבלה אחרונה", hint: "F8", icon: Printer, run: lastReceipt },
          ]).map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setMenu(null);
                item.run();
              }}
              className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-key px-4 text-base font-semibold"
            >
              <item.icon className="size-5" aria-hidden="true" />
              {item.label}
              <span className="ms-auto text-sm font-normal">{item.hint}</span>
            </button>
          ))}
        </div>
      </Overlay>
    ) : null}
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
  categories,
  empty,
  qtyByProduct,
  onAdd,
}: {
  products: Product[];
  categories: Category[];
  empty: string;
  qtyByProduct: Map<string, number>;
  onAdd: (product: Product) => void;
}) {
  return (
    <div className="scroll-pane min-h-0 flex-1">
      {products.length === 0 ? (
        <p className="py-10 text-center text-base">{empty}</p>
      ) : (
        <div className="product-grid">
          {products.map((product) => (
            <ShelfTile key={product.id} product={product} qty={qtyByProduct.get(product.id) ?? 0} tint={categoryTint(categories, product.categoryId)} onAdd={() => onAdd(product)} />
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
