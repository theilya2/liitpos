import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { MonitorPlay, Undo2 } from "lucide-react";
import { PreOrderInbox } from "@/components/pos/preorder-inbox";
import { useOpenPreOrders } from "@/components/pos/use-preorders";
import { PageHeader } from "@/components/pos/shell";
import {
  kitchenQueue,
  lateness,
  minutesWaiting,
  NEXT_LABEL,
  nextPrep,
  PREP_LABEL,
  prevPrep,
  recentlyCollected,
} from "@/lib/pos/orders";
import { usePos } from "@/lib/pos/store";
import type { Sale } from "@/lib/pos/types";

function useNow(stepMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(timer);
  }, [stepMs]);
  return now;
}

/** Short beep when a new ticket lands. Silent where audio is blocked. */
function chime() {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    // No audio on this device.
  }
}

export function KitchenPage() {
  const sales = usePos((state) => state.sales);
  const markKiosk = usePos((state) => state.markKiosk);
  const kitchenAll = usePos((state) => state.settings.kitchenAll === true);
  const now = useNow(15_000);
  const queue = useMemo(() => kitchenQueue(sales, now), [sales, now]);
  const collected = useMemo(() => recentlyCollected(sales, now), [sales, now]);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const ids = new Set(queue.filter((sale) => sale.kioskStatus === "new").map((sale) => sale.id));
    if (seen.current && [...ids].some((id) => !seen.current?.has(id))) chime();
    seen.current = ids;
  }, [queue]);

  const waiting = queue.filter(
    (sale) => sale.kioskStatus === "new" || sale.kioskStatus === "preparing",
  );
  const ready = queue.filter((sale) => sale.kioskStatus === "ready");
  const phoneOrders = useOpenPreOrders();
  const phoneNew = phoneOrders
    .filter((order) => order.status === "new")
    .map((order) => order.id)
    .join(",");
  const heard = useRef<string | null>(null);
  useEffect(() => {
    if (
      heard.current !== null &&
      phoneNew &&
      phoneNew.split(",").some((id) => !heard.current?.split(",").includes(id))
    )
      chime();
    heard.current = phoneNew;
  }, [phoneNew]);

  return (
    <div className="scroll-pane page-sheet min-h-0 flex-1">
      <div className="flex items-start justify-between gap-3 pe-3">
        <PageHeader
          title="מטבח"
          subtitle={
            kitchenAll ? "הזמנות מהקיוסק ומהקופה, לפי סדר הגעה." : "הזמנות מהקיוסק, לפי סדר הגעה."
          }
        />
        <Link
          to="/board"
          className="mt-4 flex min-h-12 shrink-0 items-center gap-2 rounded-2xl bg-surface px-3 text-sm ring-1 ring-line"
        >
          <MonitorPlay className="size-4" />
          מסך לקוחות
        </Link>
      </div>
      <div className="space-y-4 px-3 pb-6">
        <PreOrderInbox />
        {waiting.length === 0 && ready.length === 0 && phoneOrders.length === 0 ? (
          <p className="rounded-2xl bg-surface p-8 text-center text-sm text-muted ring-1 ring-line">
            אין הזמנות פתוחות. הזמנה חדשה תופיע כאן עם צפצוף.
          </p>
        ) : null}
        {waiting.length ? (
          <section>
            <h2 className="mb-2 text-sm font-semibold text-muted">להכנה · {waiting.length}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
              {waiting.map((sale) => (
                <Ticket key={sale.id} sale={sale} now={now} onMove={markKiosk} />
              ))}
            </div>
          </section>
        ) : null}
        {ready.length ? (
          <section>
            <h2 className="mb-2 text-sm font-semibold text-muted">מחכות לאיסוף · {ready.length}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
              {ready.map((sale) => (
                <Ticket key={sale.id} sale={sale} now={now} onMove={markKiosk} />
              ))}
            </div>
          </section>
        ) : null}
        {collected.length ? (
          <section>
            <h2 className="mb-2 text-sm font-semibold text-muted">נמסרו לאחרונה</h2>
            <div className="flex flex-wrap gap-2">
              {collected.map((sale) => (
                <button
                  key={sale.id}
                  type="button"
                  onClick={() => markKiosk(sale.id, "ready")}
                  className="flex min-h-12 items-center gap-2 rounded-full bg-surface px-4 text-sm ring-1 ring-line"
                  aria-label={`החזרת הזמנה ${sale.number} למוכנות`}
                >
                  <Undo2 className="size-4 text-muted" />
                  <span className="tabular-nums">{sale.number}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function Ticket({
  sale,
  now,
  onMove,
}: {
  sale: Sale;
  now: number;
  onMove: (id: string, status: NonNullable<Sale["kioskStatus"]>) => void;
}) {
  const status = sale.kioskStatus ?? "new";
  const minutes = minutesWaiting(sale, now);
  const late = status === "ready" ? "ok" : lateness(minutes);
  const next = nextPrep(status);
  const back = prevPrep(status);
  const tone =
    status === "ready"
      ? "ring-2 ring-[#12b886]"
      : late === "very"
        ? "ring-2 ring-copper"
        : late === "late"
          ? "ring-2 ring-[#f59f00]"
          : "ring-1 ring-line";
  return (
    <article className={`flex flex-col rounded-2xl bg-surface p-3 ${tone}`}>
      <header className="flex items-baseline justify-between gap-2">
        <span className="text-3xl font-bold tabular-nums">{sale.number}</span>
        <span className="text-end text-xs text-muted">
          <span className="block">
            {sale.channel === "kiosk" ? "קיוסק" : sale.registerName || "קופה"}
          </span>
          <span
            className={`block tabular-nums ${late === "very" ? "font-semibold text-copper" : ""}`}
          >
            {minutes} דק׳ · {PREP_LABEL[status]}
          </span>
        </span>
      </header>
      <ul className="mt-2 flex-1 space-y-1.5 border-t border-line pt-2">
        {sale.lines.map((line, index) => (
          <li key={index} className="text-sm">
            <span className="font-semibold tabular-nums">{line.qty}×</span>{" "}
            {baseName(line.name, line.modifiers?.map((item) => item.name) ?? [])}
            {line.modifiers?.length ? (
              <span className="block ps-5 text-xs text-muted">
                {line.modifiers.map((item) => item.name).join(" · ")}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        {back ? (
          <button
            type="button"
            onClick={() => onMove(sale.id, back)}
            aria-label="צעד אחורה"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-paper ring-1 ring-line"
          >
            <Undo2 className="size-4" />
          </button>
        ) : null}
        {next ? (
          <button
            type="button"
            onClick={() => onMove(sale.id, next)}
            className={`h-12 flex-1 rounded-xl text-base font-semibold ${status === "preparing" ? "bg-[#12b886] text-white" : "bg-pine text-pine-ink"}`}
          >
            {NEXT_LABEL[status]}
          </button>
        ) : null}
      </div>
    </article>
  );
}

/** Line names repeat the modifiers ("לאטה · גדול · שיבולת"); the ticket lists them on their own row. */
function baseName(name: string, modifiers: string[]): string {
  if (!modifiers.length) return name;
  const parts = name.split(" · ");
  return parts.filter((part) => !modifiers.includes(part)).join(" · ") || name;
}
