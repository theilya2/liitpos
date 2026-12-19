import { roundMoney } from "@/lib/pos/money";
import { buildConfiguredLine, hasEnough } from "@/lib/pos/options";
import { normalizeIsraeliMobile } from "@/lib/pos/phone";
import type { Category, PreOrder, PreOrderStatus, Product, SaleLine } from "@/lib/pos/types";

export const PREORDER_STATUSES: PreOrderStatus[] = ["new", "accepted", "ready", "done", "rejected"];

export const PREORDER_LABEL: Record<PreOrderStatus, string> = {
  new: "ממתינה לאישור",
  accepted: "בהכנה",
  ready: "מוכנה לאיסוף",
  done: "נאספה",
  rejected: "לא התקבלה",
};

export const PREORDER_LIMITS = { lines: 30, qty: 20, total: 3000, name: 30, note: 140 };

const TOKEN = /^[A-Za-z0-9_-]{22,64}$/;
const ORDER_ID = /^[A-Za-z0-9_-]{8,40}$/;

export function isOrderToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN.test(value);
}

export function isPreOrderId(value: unknown): value is string {
  return typeof value === "string" && ORDER_ID.test(value);
}

export function preorderCloudId(businessId: string, id: string): string {
  return `preorder:${businessId}:${id}`;
}

export function preorderSyncMark(order: PreOrder): string {
  return `${order.status}:${order.statusAt}`;
}

/** The number shown on the board: "נ12", so it never clashes with receipt numbers. */
export function preorderLabel(order: Pick<PreOrder, "number">): string {
  return `נ${order.number}`;
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  let out = "";
  for (const char of value)
    out += char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? " " : char;
  return out.trim().slice(0, max);
}

function cleanLine(value: unknown): SaleLine | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<SaleLine>;
  const qty = Number(raw.qty);
  const unitPrice = Number(raw.unitPrice);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0)
    return null;
  return {
    productId: typeof raw.productId === "string" ? raw.productId.slice(0, 40) : null,
    variantId: typeof raw.variantId === "string" ? raw.variantId.slice(0, 40) : null,
    sku: text(raw.sku, 40),
    name: text(raw.name, 80) || "פריט",
    unitPrice: roundMoney(unitPrice),
    qty,
    lineTotal: roundMoney(unitPrice * qty),
    modifiers: Array.isArray(raw.modifiers)
      ? raw.modifiers
          .filter((item) => item && typeof item === "object")
          .slice(0, 12)
          .map((item) => ({
            groupId: text(item.groupId, 40),
            optionId: text(item.optionId, 40),
            name: text(item.name, 40),
            price: roundMoney(Number(item.price) || 0),
          }))
      : [],
  };
}

/** Reads a stored pre-order. Anything malformed is dropped. */
export function cleanPreOrder(value: unknown): PreOrder | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<PreOrder>;
  if (!isPreOrderId(raw.id)) return null;
  if (typeof raw.createdAt !== "string" || Number.isNaN(Date.parse(raw.createdAt))) return null;
  const lines = Array.isArray(raw.lines)
    ? raw.lines
        .map(cleanLine)
        .filter((line): line is SaleLine => Boolean(line))
        .slice(0, PREORDER_LIMITS.lines)
    : [];
  if (!lines.length) return null;
  const status = PREORDER_STATUSES.includes(raw.status as PreOrderStatus)
    ? (raw.status as PreOrderStatus)
    : "new";
  const number = Number(raw.number);
  return {
    id: raw.id,
    number: Number.isInteger(number) && number > 0 && number < 1000 ? number : 1,
    createdAt: new Date(raw.createdAt).toISOString(),
    name: text(raw.name, PREORDER_LIMITS.name),
    phone: normalizeIsraeliMobile(typeof raw.phone === "string" ? raw.phone : "") ?? "",
    note: text(raw.note, PREORDER_LIMITS.note),
    pickupAt:
      typeof raw.pickupAt === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.pickupAt)
        ? raw.pickupAt
        : "",
    lines,
    total: roundMoney(lines.reduce((sum, line) => sum + line.lineTotal, 0)),
    status,
    statusAt:
      typeof raw.statusAt === "string" && !Number.isNaN(Date.parse(raw.statusAt))
        ? new Date(raw.statusAt).toISOString()
        : new Date(raw.createdAt).toISOString(),
  };
}

export function cleanPreOrders(value: unknown): PreOrder[] {
  if (!Array.isArray(value)) return [];
  return value.map(cleanPreOrder).filter((order): order is PreOrder => Boolean(order));
}

/** What a customer sends. Prices are never taken from the phone. */
export type PreOrderRequest = {
  name: string;
  phone: string;
  note?: string;
  pickupAt?: string;
  lines: {
    productId: string;
    variantId?: string | null;
    picks?: { groupId: string; optionId: string }[];
    qty: number;
  }[];
};

/**
 * Builds a pre-order from the customer's request against the live menu.
 * Only active kiosk products, today's prices and stock on hand.
 */
export function buildPreOrder(input: {
  request: PreOrderRequest;
  products: Product[];
  id: string;
  number: number;
  now: string;
}): { ok: true; order: PreOrder } | { ok: false; error: string } {
  const name = text(input.request.name, PREORDER_LIMITS.name);
  if (name.length < 2) return { ok: false, error: "צריך שם לאיסוף." };
  const phone = normalizeIsraeliMobile(
    typeof input.request.phone === "string" ? input.request.phone : "",
  );
  if (!phone) return { ok: false, error: "צריך מספר נייד תקין." };
  const pickupAt =
    typeof input.request.pickupAt === "string" &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(input.request.pickupAt)
      ? input.request.pickupAt
      : "";
  const asked = Array.isArray(input.request.lines)
    ? input.request.lines.slice(0, PREORDER_LIMITS.lines + 1)
    : [];
  if (!asked.length) return { ok: false, error: "ההזמנה ריקה." };
  if (asked.length > PREORDER_LIMITS.lines)
    return { ok: false, error: "יותר מדי פריטים בהזמנה אחת." };
  const byId = new Map(input.products.map((product) => [product.id, product]));
  const taken = new Map<string, number>();
  const lines: SaleLine[] = [];
  for (const item of asked) {
    const product = typeof item?.productId === "string" ? byId.get(item.productId) : undefined;
    if (!product || !product.active || !product.kiosk)
      return { ok: false, error: "אחד הפריטים כבר לא בתפריט. מרעננים ומנסים שוב." };
    const qty = Math.round(Number(item.qty));
    if (!Number.isFinite(qty) || qty < 1 || qty > PREORDER_LIMITS.qty)
      return { ok: false, error: "כמות לא תקינה." };
    const picks = Array.isArray(item.picks)
      ? item.picks
          .filter(
            (pick) => pick && typeof pick.groupId === "string" && typeof pick.optionId === "string",
          )
          .slice(0, 20)
          .map((pick) => ({ groupId: pick.groupId, optionId: pick.optionId }))
      : [];
    const line = buildConfiguredLine({
      product,
      variantId: typeof item.variantId === "string" ? item.variantId : null,
      picks,
      qty,
      key: "p",
    });
    if (!line) return { ok: false, error: `צריך לבחור אפשרויות ל${product.name}.` };
    const stockKey = `${product.id}:${line.variantId ?? ""}`;
    const want = (taken.get(stockKey) ?? 0) + qty;
    if (!hasEnough(product, line.variantId, want))
      return { ok: false, error: `${product.name} אזל.` };
    taken.set(stockKey, want);
    lines.push({
      productId: product.id,
      variantId: line.variantId ?? null,
      sku: line.sku ?? "",
      name: line.name,
      unitPrice: line.unitPrice,
      qty,
      lineTotal: roundMoney(line.unitPrice * qty),
      modifiers: line.modifiers ?? [],
    });
  }
  const total = roundMoney(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  if (total > PREORDER_LIMITS.total)
    return { ok: false, error: "סכום ההזמנה גבוה מדי להזמנה מהנייד." };
  return {
    ok: true,
    order: {
      id: input.id,
      number: input.number,
      createdAt: input.now,
      name,
      phone,
      note: text(input.request.note, PREORDER_LIMITS.note),
      pickupAt,
      lines,
      total,
      status: "new",
      statusAt: input.now,
    },
  };
}

export type PublicMenu = {
  businessName: string;
  logo: string | null;
  categories: Category[];
  products: Product[];
};

/** Menu safe to show to anyone with the link: no cost, supplier or exact stock. */
export function publicMenu(input: {
  businessName: string;
  logo: string | null;
  categories: Category[];
  products: Product[];
}): PublicMenu {
  const products = input.products
    .filter((product) => product.active && product.kiosk)
    .map((product) => ({
      id: product.id,
      name: product.name,
      price: product.price,
      categoryId: product.categoryId,
      sku: "",
      favorite: false,
      active: true,
      image: product.image,
      trackStock: product.trackStock,
      stock: product.trackStock ? Math.max(0, Math.min(20, product.stock)) : 0,
      lowStock: 0,
      shelf: "off" as const,
      kiosk: true,
      extras: product.extras ?? [],
      variants: (product.variants ?? [])
        .filter((variant) => variant.active !== false)
        .map((variant) => ({
          ...variant,
          sku: "",
          barcode: "",
          stock: product.trackStock ? Math.max(0, Math.min(20, variant.stock)) : 0,
        })),
      modifierGroups: product.modifierGroups ?? [],
    }));
  const used = new Set(products.map((product) => product.categoryId));
  return {
    businessName: input.businessName,
    logo: input.logo,
    categories: input.categories.filter((category) => used.has(category.id)),
    products,
  };
}

/** Next short number: one past the highest of today's orders, back to 1 after 999. */
export function nextPreOrderNumber(todays: { number: number }[]): number {
  const top = todays.reduce((max, order) => Math.max(max, order.number), 0);
  return top >= 999 ? 1 : top + 1;
}
