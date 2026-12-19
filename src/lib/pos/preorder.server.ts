import { getSql } from "@/lib/db";
import {
  buildPreOrder,
  cleanPreOrder,
  isOrderToken,
  isPreOrderId,
  nextPreOrderNumber,
  preorderCloudId,
  publicMenu,
  type PreOrderRequest,
  type PublicMenu,
} from "@/lib/pos/preorder";
import type { Category, PreOrder, Product } from "@/lib/pos/types";

type Shop = { userId: string; businessId: string; businessName: string; logo: string | null };

function parse(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const value = JSON.parse(raw) as unknown;
      return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/** The business behind an order link, only while ordering is switched on. */
async function shopFor(token: string): Promise<Shop | null> {
  if (!isOrderToken(token)) return null;
  const sql = await getSql();
  const rows = await sql<{ user_id: string; business_id: string; doc: string }>`
    select user_id, business_id, doc::text as doc
    from pos_docs
    where kind = 'settings' and deleted = false and doc->>'orderToken' = ${token}
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  const settings = parse(row.doc);
  if (settings.ordering !== true) return null;
  return {
    userId: row.user_id,
    businessId: row.business_id,
    businessName: typeof settings.businessName === "string" ? settings.businessName : "",
    logo: typeof settings.logo === "string" ? settings.logo : null,
  };
}

async function catalogFor(shop: Shop): Promise<{ categories: Category[]; products: Product[] }> {
  const sql = await getSql();
  const rows = await sql<{ doc: string }>`
    select doc::text as doc from pos_docs
    where user_id = ${shop.userId} and id = ${`catalog:${shop.businessId}`} and deleted = false
    limit 1
  `;
  const doc = parse(rows[0]?.doc);
  return {
    categories: Array.isArray(doc.categories) ? (doc.categories as Category[]) : [],
    products: Array.isArray(doc.products) ? (doc.products as Product[]) : [],
  };
}

export async function loadOrderMenu(token: string): Promise<PublicMenu | null> {
  const shop = await shopFor(token);
  if (!shop) return null;
  const catalog = await catalogFor(shop);
  return publicMenu({ businessName: shop.businessName, logo: shop.logo, ...catalog });
}

function newOrderId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function createPreOrder(
  token: string,
  request: PreOrderRequest,
): Promise<{ ok: true; id: string; number: number } | { ok: false; error: string }> {
  const shop = await shopFor(token);
  if (!shop) return { ok: false, error: "ההזמנות מהנייד סגורות כרגע." };
  const sql = await getSql();
  const recent = await sql<{ doc: string; updated_at: string }>`
    select doc::text as doc, updated_at::text as updated_at from pos_docs
    where user_id = ${shop.userId} and kind = 'preorder' and business_id = ${shop.businessId}
      and updated_at > now() - interval '18 hours'
  `;
  const orders = recent
    .map((row) => cleanPreOrder(parse(row.doc)))
    .filter((order): order is PreOrder => Boolean(order));
  const tenMinutes = Date.now() - 10 * 60_000;
  if (
    orders.filter((order) => order.status === "new" && Date.parse(order.createdAt) > tenMinutes)
      .length >= 25
  ) {
    return { ok: false, error: "יש עומס הזמנות כרגע. נסו שוב בעוד כמה דקות." };
  }
  const catalog = await catalogFor(shop);
  const now = new Date().toISOString();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const todays = orders.filter((order) => Date.parse(order.createdAt) >= startOfDay.getTime());
  const built = buildPreOrder({
    request,
    products: catalog.products,
    id: newOrderId(),
    number: nextPreOrderNumber(todays),
    now,
  });
  if (!built.ok) return built;
  const open = orders.filter(
    (order) =>
      order.phone === built.order.phone && (order.status === "new" || order.status === "accepted"),
  );
  if (open.length >= 3) return { ok: false, error: "יש כבר כמה הזמנות פתוחות מהמספר הזה." };
  await sql`
    insert into pos_docs (user_id, id, kind, business_id, updated_at, deleted, doc)
    values (${shop.userId}, ${preorderCloudId(shop.businessId, built.order.id)}, 'preorder', ${shop.businessId}, now(), false, ${JSON.stringify(built.order)}::jsonb)
  `;
  return { ok: true, id: built.order.id, number: built.order.number };
}

export type PreOrderView = Pick<
  PreOrder,
  "id" | "number" | "name" | "status" | "statusAt" | "lines" | "total" | "pickupAt" | "createdAt"
> & { businessName: string };

export async function readPreOrder(token: string, id: string): Promise<PreOrderView | null> {
  if (!isPreOrderId(id)) return null;
  const shop = await shopFor(token);
  if (!shop) return null;
  const sql = await getSql();
  const rows = await sql<{ doc: string }>`
    select doc::text as doc from pos_docs
    where user_id = ${shop.userId} and id = ${preorderCloudId(shop.businessId, id)} and deleted = false
    limit 1
  `;
  const order = cleanPreOrder(parse(rows[0]?.doc));
  if (!order) return null;
  return {
    id: order.id,
    number: order.number,
    name: order.name,
    status: order.status,
    statusAt: order.statusAt,
    lines: order.lines,
    total: order.total,
    pickupAt: order.pickupAt,
    createdAt: order.createdAt,
    businessName: shop.businessName,
  };
}
