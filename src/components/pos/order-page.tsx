import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, Clock3, Minus, Plus, ShoppingBag, X } from "lucide-react";
import { OptionSheet } from "@/components/pos/option-sheet";
import { companyLogo } from "@/lib/pos/kiosk";
import { formatILS, roundMoney } from "@/lib/pos/money";
import { activeVariants, groupsFor, hasEnough } from "@/lib/pos/options";
import { normalizeIsraeliMobile } from "@/lib/pos/phone";
import { PREORDER_LABEL, type PublicMenu } from "@/lib/pos/preorder";
import { getPreOrderStatus, placePreOrder } from "@/lib/pos/preorder.functions";
import type { PreOrderView } from "@/lib/pos/preorder.server";
import type { CartLine, Product } from "@/lib/pos/types";

const SAVED = "liitpos.preorder.";

function readSaved(token: string): string {
  try {
    return window.localStorage.getItem(SAVED + token) ?? "";
  } catch {
    return "";
  }
}

function writeSaved(token: string, id: string) {
  try {
    if (id) window.localStorage.setItem(SAVED + token, id);
    else window.localStorage.removeItem(SAVED + token);
  } catch {
    // Not remembered: the status stays on screen until the page closes.
  }
}

/** Pickup choices every 15 minutes for the next three hours. */
function pickupSlots(now: Date): string[] {
  const start = new Date(now);
  start.setMinutes(Math.ceil((start.getMinutes() + 15) / 15) * 15, 0, 0);
  const out: string[] = [];
  for (let index = 0; index < 12; index += 1) {
    const slot = new Date(start.getTime() + index * 15 * 60_000);
    if (slot.getDate() !== now.getDate()) break;
    out.push(
      `${String(slot.getHours()).padStart(2, "0")}:${String(slot.getMinutes()).padStart(2, "0")}`,
    );
  }
  return out;
}

export function OrderPage({ token, menu }: { token: string; menu: PublicMenu | null }) {
  const [orderId, setOrderId] = useState("");
  useEffect(() => setOrderId(readSaved(token)), [token]);

  if (!menu) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center p-6 text-center">
        <ShoppingBag className="size-10 text-muted" />
        <h1 className="mt-3 text-xl font-semibold">ההזמנות מהנייד סגורות כרגע</h1>
        <p className="mt-1 text-sm text-muted">אפשר להזמין בקופה או בקיוסק במקום.</p>
      </main>
    );
  }
  if (orderId) {
    return (
      <StatusView
        token={token}
        id={orderId}
        menu={menu}
        onNew={() => {
          writeSaved(token, "");
          setOrderId("");
        }}
      />
    );
  }
  return (
    <MenuView
      token={token}
      menu={menu}
      onPlaced={(id) => {
        writeSaved(token, id);
        setOrderId(id);
      }}
    />
  );
}

function Header({ menu }: { menu: PublicMenu }) {
  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur">
      <img
        src={companyLogo(menu.logo)}
        alt=""
        className="h-11 w-11 rounded-xl bg-white object-contain p-1 ring-1 ring-line"
      />
      <div className="min-w-0">
        <h1 className="truncate text-lg font-semibold">{menu.businessName || "הזמנה"}</h1>
        <p className="text-xs text-muted">מזמינים מהנייד · משלמים באיסוף</p>
      </div>
    </header>
  );
}

function MenuView({
  token,
  menu,
  onPlaced,
}: {
  token: string;
  menu: PublicMenu;
  onPlaced: (id: string) => void;
}) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [category, setCategory] = useState<string>("all");
  const [pick, setPick] = useState<Product | null>(null);
  const [checkout, setCheckout] = useState(false);
  const shown =
    category === "all"
      ? menu.products
      : menu.products.filter((product) => product.categoryId === category);
  const total = roundMoney(cart.reduce((sum, line) => sum + line.unitPrice * line.qty, 0));
  const count = cart.reduce((sum, line) => sum + line.qty, 0);
  const byId = useMemo(
    () => new Map(menu.products.map((product) => [product.id, product])),
    [menu.products],
  );

  function taken(productId: string, variantId: string | null): number {
    return cart
      .filter((line) => line.productId === productId && (line.variantId ?? null) === variantId)
      .reduce((sum, line) => sum + line.qty, 0);
  }

  function add(product: Product) {
    if (
      activeVariants(product).length ||
      groupsFor(product).some((group) => group.options.length)
    ) {
      setPick(product);
      return;
    }
    if (!hasEnough(product, null, taken(product.id, null) + 1)) return;
    setCart((current) => {
      const same = current.find(
        (line) => line.productId === product.id && !line.variantId && !line.modifiers?.length,
      );
      if (same)
        return current.map((line) => (line === same ? { ...line, qty: line.qty + 1 } : line));
      return [
        ...current,
        {
          key: crypto.randomUUID(),
          productId: product.id,
          variantId: null,
          name: product.name,
          unitPrice: product.price,
          qty: 1,
          modifiers: [],
        },
      ];
    });
  }

  return (
    <main className="mx-auto min-h-dvh max-w-2xl pb-28">
      <Header menu={menu} />
      {menu.categories.length > 1 ? (
        <nav className="flex gap-2 overflow-x-auto px-4 py-3">
          {[{ id: "all", name: "הכל" }, ...menu.categories].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setCategory(item.id)}
              className={`h-11 shrink-0 rounded-full px-4 text-sm ${category === item.id ? "bg-pine font-semibold text-pine-ink" : "bg-surface ring-1 ring-line"}`}
            >
              {item.name}
            </button>
          ))}
        </nav>
      ) : null}
      <ul className="space-y-2 px-4 pt-2">
        {shown.map((product) => {
          const out = !hasEnough(product, null, 1) && !activeVariants(product).length;
          return (
            <li key={product.id}>
              <button
                type="button"
                disabled={out}
                onClick={() => add(product)}
                className="flex w-full items-center gap-3 rounded-2xl bg-surface p-2 text-start ring-1 ring-line disabled:opacity-50"
              >
                <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-pine-soft">
                  {product.image ? (
                    <img src={product.image} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-2xl font-semibold text-pine">
                      {product.name.slice(0, 1)}
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{product.name}</span>
                  <span className="mt-0.5 block text-sm tabular-nums text-muted">
                    {out ? "אזל" : formatILS(product.price)}
                  </span>
                </span>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pine text-pine-ink">
                  <Plus className="size-5" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {count ? (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 p-3 backdrop-blur"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <button
            type="button"
            onClick={() => setCheckout(true)}
            className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between rounded-2xl bg-pine px-4 text-lg font-semibold text-pine-ink"
          >
            <span>לסיכום ההזמנה · {count}</span>
            <span className="tabular-nums">{formatILS(total)}</span>
          </button>
        </div>
      ) : null}
      {pick ? (
        <OptionSheet
          product={pick}
          taken={(variantId) => taken(pick.id, variantId)}
          onClose={() => setPick(null)}
          onAdd={(line) => {
            setCart((current) => [...current, line]);
            setPick(null);
          }}
        />
      ) : null}
      {checkout ? (
        <Checkout
          token={token}
          cart={cart}
          byId={byId}
          onCart={setCart}
          onClose={() => setCheckout(false)}
          onPlaced={onPlaced}
        />
      ) : null}
    </main>
  );
}

function Panel({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="scroll-pane max-h-[92dvh] w-full max-w-lg rounded-t-3xl bg-surface p-4 sm:rounded-3xl"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגירה"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-paper"
          >
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Checkout({
  token,
  cart,
  byId,
  onCart,
  onClose,
  onPlaced,
}: {
  token: string;
  cart: CartLine[];
  byId: Map<string, Product>;
  onCart: (next: CartLine[]) => void;
  onClose: () => void;
  onPlaced: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pickupAt, setPickupAt] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const slots = useMemo(() => pickupSlots(new Date()), []);
  const total = roundMoney(cart.reduce((sum, line) => sum + line.unitPrice * line.qty, 0));
  const phoneOk = Boolean(normalizeIsraeliMobile(phone));
  const ready = name.trim().length >= 2 && phoneOk && cart.length > 0 && !busy;

  function bump(line: CartLine, delta: number) {
    const product = line.productId ? byId.get(line.productId) : undefined;
    if (delta > 0 && product) {
      const sameStock = cart
        .filter(
          (item) =>
            item.productId === line.productId &&
            (item.variantId ?? null) === (line.variantId ?? null),
        )
        .reduce((sum, item) => sum + item.qty, 0);
      if (!hasEnough(product, line.variantId ?? null, sameStock + 1)) return;
    }
    const next = cart
      .map((item) => (item.key === line.key ? { ...item, qty: item.qty + delta } : item))
      .filter((item) => item.qty > 0);
    onCart(next);
    if (!next.length) onClose();
  }

  async function send() {
    setBusy(true);
    setError("");
    const result = await placePreOrder({
      data: {
        token,
        request: {
          name,
          phone,
          note,
          pickupAt,
          lines: cart.map((line) => ({
            productId: line.productId ?? "",
            variantId: line.variantId ?? null,
            picks: (line.modifiers ?? []).map((item) => ({
              groupId: item.groupId,
              optionId: item.optionId,
            })),
            qty: line.qty,
          })),
        },
      },
    }).catch(() => ({ ok: false as const, error: "אין חיבור. בודקים את האינטרנט ומנסים שוב." }));
    setBusy(false);
    if (result.ok) onPlaced(result.id);
    else setError(result.error);
  }

  return (
    <Panel title="סיכום ההזמנה" onClose={onClose}>
      <ul className="divide-y divide-line">
        {cart.map((line) => (
          <li key={line.key} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{line.name}</p>
              <p className="text-sm tabular-nums text-muted">
                {formatILS(line.unitPrice * line.qty)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => bump(line, -1)}
              aria-label="פחות"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-paper ring-1 ring-line"
            >
              <Minus className="size-4" />
            </button>
            <span className="w-6 text-center tabular-nums">{line.qty}</span>
            <button
              type="button"
              onClick={() => bump(line, 1)}
              aria-label="עוד"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-paper ring-1 ring-line"
            >
              <Plus className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex justify-between text-lg font-semibold">
        <span>לתשלום באיסוף</span>
        <span className="tabular-nums">{formatILS(total)}</span>
      </div>
      <div className="mt-4 space-y-3">
        <label className="block">
          <span className="mb-1 block text-sm text-muted">שם לאיסוף</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value.slice(0, 30))}
            autoComplete="given-name"
            className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm text-muted">טלפון נייד</span>
          <input
            value={phone}
            onChange={(event) =>
              setPhone(event.target.value.replace(/[^\d+\- ]/g, "").slice(0, 16))
            }
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            dir="ltr"
            placeholder="050-0000000"
            className={`h-12 w-full rounded-xl bg-paper px-3 text-center tabular-nums ring-1 ${phone && !phoneOk ? "ring-copper" : "ring-line"}`}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm text-muted">מתי לאסוף</span>
          <select
            value={pickupAt}
            onChange={(event) => setPickupAt(event.target.value)}
            className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line"
          >
            <option value="">כמה שיותר מהר</option>
            {slots.map((slot) => (
              <option key={slot} value={slot}>
                {slot}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm text-muted">הערה (לא חובה)</span>
          <input
            value={note}
            onChange={(event) => setNote(event.target.value.slice(0, 140))}
            className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line"
          />
        </label>
      </div>
      {error ? <p className="mt-3 text-sm text-copper">{error}</p> : null}
      <button
        type="button"
        disabled={!ready}
        onClick={() => void send()}
        className="mt-4 h-14 w-full rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40"
      >
        {busy ? "שולחים…" : "שליחת הזמנה"}
      </button>
      <p className="mt-2 text-center text-xs text-muted">
        התשלום בקופה כשאוספים. המספר משמש רק לעדכון על ההזמנה.
      </p>
    </Panel>
  );
}

function StatusView({
  token,
  id,
  menu,
  onNew,
}: {
  token: string;
  id: string;
  menu: PublicMenu;
  onNew: () => void;
}) {
  const [order, setOrder] = useState<PreOrderView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    async function poll() {
      const result = await getPreOrderStatus({ data: { token, id } }).catch(() => null);
      if (!alive) return;
      if (result) setOrder(result.order);
      const final =
        result?.order && (result.order.status === "done" || result.order.status === "rejected");
      if (!final) timer = window.setTimeout(() => void poll(), 10_000);
    }
    void poll();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [token, id]);

  if (order === null) {
    return (
      <main className="mx-auto min-h-dvh max-w-md">
        <Header menu={menu} />
        <div className="p-6 text-center">
          <p className="text-muted">לא מצאנו את ההזמנה.</p>
          <button
            type="button"
            onClick={onNew}
            className="mt-4 h-12 rounded-2xl bg-pine px-6 font-semibold text-pine-ink"
          >
            הזמנה חדשה
          </button>
        </div>
      </main>
    );
  }
  const status = order?.status ?? "new";
  const steps = ["new", "accepted", "ready"] as const;
  const reached = status === "done" ? 3 : steps.indexOf(status as (typeof steps)[number]);
  return (
    <main className="mx-auto min-h-dvh max-w-md pb-10">
      <Header menu={menu} />
      <div className="p-5 text-center">
        {status === "ready" || status === "done" ? (
          <CheckCircle2 className="mx-auto size-14 text-[#12b886]" />
        ) : (
          <Clock3 className="mx-auto size-14 text-pine" />
        )}
        <p className="mt-3 text-sm text-muted">מספר ההזמנה</p>
        <p className="text-6xl font-bold tabular-nums">{order ? `נ${order.number}` : "…"}</p>
        <p className={`mt-3 text-xl font-semibold ${status === "rejected" ? "text-copper" : ""}`}>
          {PREORDER_LABEL[status]}
        </p>
        {status === "rejected" ? (
          <p className="mt-1 text-sm text-muted">
            העסק לא יכול להכין את ההזמנה כרגע. אפשר להזמין במקום.
          </p>
        ) : null}
        {status === "ready" ? <p className="mt-1 text-sm">מחכה לכם בדלפק. משלמים באיסוף.</p> : null}
        {status === "new" ? (
          <p className="mt-1 text-sm text-muted">העסק יאשר בעוד רגע. הדף מתעדכן לבד.</p>
        ) : null}
        {status !== "rejected" ? (
          <ol className="mx-auto mt-5 flex max-w-xs justify-between">
            {["נשלחה", "בהכנה", "מוכנה"].map((label, index) => (
              <li key={label} className="flex flex-1 flex-col items-center gap-1 text-xs">
                <span
                  className={`h-3 w-3 rounded-full ${index <= reached ? "bg-pine" : "bg-line"}`}
                />
                <span className={index <= reached ? "font-semibold" : "text-muted"}>{label}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
      {order ? (
        <section className="mx-4 rounded-2xl bg-surface p-4 ring-1 ring-line">
          <ul className="space-y-1 text-sm">
            {order.lines.map((line, index) => (
              <li key={index} className="flex justify-between gap-2">
                <span>
                  {line.qty} × {line.name}
                </span>
                <span className="tabular-nums">{formatILS(line.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex justify-between border-t border-line pt-2 font-semibold">
            <span>לתשלום באיסוף</span>
            <span className="tabular-nums">{formatILS(order.total)}</span>
          </div>
          <p className="mt-2 text-xs text-muted">
            על שם {order.name}
            {order.pickupAt ? ` · איסוף ב-${order.pickupAt}` : ""}
          </p>
        </section>
      ) : null}
      {status === "done" || status === "rejected" ? (
        <div className="px-4 pt-4">
          <button
            type="button"
            onClick={onNew}
            className="h-12 w-full rounded-2xl bg-pine font-semibold text-pine-ink"
          >
            הזמנה חדשה
          </button>
        </div>
      ) : null}
    </main>
  );
}
