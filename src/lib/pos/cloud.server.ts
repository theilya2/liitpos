import { getSql } from "@/lib/db";
import { isDocKind, type CloudDoc, type DocKind, type Json } from "@/lib/pos/docs";
import type { SeriesFloor } from "@/lib/pos/invoice";
import { reconcilePush } from "@/lib/pos/merge";

type DocRow = {
  id: string;
  kind: string;
  business_id: string;
  updated_at: string;
  deleted: boolean;
  doc: unknown;
};

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

function cleanDoc(input: unknown): CloudDoc | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  if (typeof raw.id !== "string" || raw.id.length > 80) return null;
  if (typeof raw.kind !== "string" || !isDocKind(raw.kind)) return null;
  if (typeof raw.businessId !== "string" || raw.businessId.length > 40) return null;
  if (typeof raw.updatedAt !== "string" || Number.isNaN(Date.parse(raw.updatedAt))) return null;
  const encoded = JSON.stringify(raw.doc ?? {});
  if (encoded.length > 1_500_000) return null;
  return {
    id: raw.id,
    kind: raw.kind,
    businessId: raw.businessId,
    updatedAt: new Date(raw.updatedAt).toISOString(),
    deleted: Boolean(raw.deleted),
    doc: (raw.doc ?? {}) as Json,
  };
}

export function acceptedCloudDocs(input: unknown[]): CloudDoc[] {
  return input.map(cleanDoc).filter((doc): doc is CloudDoc => Boolean(doc));
}

function toCloud(row: DocRow): CloudDoc | null {
  if (!isDocKind(row.kind)) return null;
  return {
    id: row.id,
    kind: row.kind as DocKind,
    businessId: row.business_id,
    updatedAt: row.updated_at,
    deleted: Boolean(row.deleted),
    doc: asObject(row.doc) as Json,
  };
}

export async function pullDocsForUser(userId: string, since: string | null) {
  const sql = await getSql();
  const rows = since
    ? await sql<DocRow>`
        select id, kind, business_id, updated_at::text as updated_at, deleted, doc::text as doc
        from pos_docs
        where user_id = ${userId} and updated_at > ${since}::timestamptz
        order by updated_at asc
        limit 500
      `
    : await sql<DocRow>`
        select id, kind, business_id, updated_at::text as updated_at, deleted, doc::text as doc
        from pos_docs
        where user_id = ${userId}
        order by updated_at asc
        limit 500
      `;
  const clock = await sql<{ now: string }>`select now()::text as now`;
  return {
    docs: rows.map(toCloud).filter((doc): doc is CloudDoc => Boolean(doc)),
    serverTime: clock[0]?.now ?? new Date().toISOString(),
  };
}

export async function pushDocsForUser(userId: string, docs: CloudDoc[]) {
  const sql = await getSql();
  const ids = [
    ...new Set([
      ...docs.map((doc) => doc.id),
      ...docs.map((doc) => doc.businessId).filter(Boolean).map((businessId) => `catalog:${businessId}`),
    ]),
  ];
  const existing = ids.length
    ? (
        await sql.query<DocRow>(
          `select id, kind, business_id, updated_at::text as updated_at, deleted, doc::text as doc
           from pos_docs where user_id = $1 and id in (${ids.map((_, index) => `$${index + 2}`).join(", ")})`,
          [userId, ...ids],
        )
      )
        .map(toCloud)
        .filter((doc): doc is CloudDoc => Boolean(doc))
    : [];
  const result = reconcilePush(existing, docs);
  for (const doc of result.upserts) {
    await sql`
      insert into pos_docs (user_id, id, kind, business_id, updated_at, deleted, doc)
      values (
        ${userId},
        ${doc.id},
        ${doc.kind},
        ${doc.businessId},
        ${doc.updatedAt}::timestamptz,
        ${doc.deleted},
        ${JSON.stringify(doc.doc)}::jsonb
      )
      on conflict (user_id, id) do update set
        kind = excluded.kind,
        business_id = excluded.business_id,
        updated_at = excluded.updated_at,
        deleted = excluded.deleted,
        doc = excluded.doc
    `;
  }
  return { accepted: result.accepted, skipped: result.skipped };
}

type FloorRow = {
  tax: string | number | null;
  credit: string | number | null;
  z: string | number | null;
  grand_sales: string | number | null;
  grand_credits: string | number | null;
};

function whole(value: string | number | null): number {
  const number = Number(value ?? 0);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function amount(value: string | number | null): number {
  const number = Number(value ?? 0);
  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : 0;
}

/**
 * Highest tax invoice, credit invoice and Z numbers the cloud holds for one
 * register's series, with its running Z totals. A register adopts these before
 * it issues anything, so a reinstalled or replaced device continues the series.
 * It reads every stored document of that business, not one pull page.
 */
export async function seriesFloorFor(userId: string, businessId: string, registerNo: number): Promise<SeriesFloor> {
  const sql = await getSql();
  const series = String(registerNo);
  const rows = await sql<FloorRow>`
    select
      max(case when kind = 'sale' and doc->'invoice'->>'type' = 'tax-invoice-receipt' and doc->'invoice'->>'seq' ~ '^[0-9]{1,15}$'
        then (doc->'invoice'->>'seq')::bigint end) as tax,
      max(case when kind = 'sale' and doc->'invoice'->>'type' = 'tax-credit-invoice' and doc->'invoice'->>'seq' ~ '^[0-9]{1,15}$'
        then (doc->'invoice'->>'seq')::bigint end) as credit,
      max(case when kind = 'z' and doc->>'zSeq' ~ '^[0-9]{1,15}$' then (doc->>'zSeq')::bigint end) as z,
      max(case when kind = 'z' and doc->>'zSeq' is not null and doc->>'grandSales' ~ '^[0-9]{1,13}([.][0-9]+)?$'
        then (doc->>'grandSales')::numeric end) as grand_sales,
      max(case when kind = 'z' and doc->>'zSeq' is not null and doc->>'grandCredits' ~ '^[0-9]{1,13}([.][0-9]+)?$'
        then (doc->>'grandCredits')::numeric end) as grand_credits
    from pos_docs
    where user_id = ${userId}
      and business_id = ${businessId}
      and kind in ('sale', 'z')
      and (
        (kind = 'sale' and doc->'invoice'->>'series' = ${series})
        or (kind = 'z' and doc->>'registerNo' = ${series})
      )
  `;
  const row = rows[0] ?? { tax: 0, credit: 0, z: 0, grand_sales: 0, grand_credits: 0 };
  return {
    businessId,
    registerNo,
    tax: whole(row.tax),
    credit: whole(row.credit),
    z: whole(row.z),
    grandSales: amount(row.grand_sales),
    grandCredits: amount(row.grand_credits),
  };
}
