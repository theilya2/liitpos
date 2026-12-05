import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { companyLogo } from "@/lib/pos/kiosk";
import { pickupBoard, READY_LINGER_MS } from "@/lib/pos/orders";
import { preorderLabel } from "@/lib/pos/preorder";
import { usePos } from "@/lib/pos/store";
import { ExitGate } from "@/components/pos/kiosk-page";

/** Customer-facing pickup screen for a TV or a spare tablet. */
export function BoardPage() {
  const sales = usePos((state) => state.sales);
  const settings = usePos((state) => state.settings);
  const lock = usePos((state) => state.lock);
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());
  const [exitOpen, setExitOpen] = useState(false);
  const preorders = usePos((state) => state.preorders);
  const board = useMemo(() => {
    const base = pickupBoard(sales, now);
    const phone = (preorders ?? []).filter(
      (order) => Date.parse(order.createdAt) > now - 18 * 3_600_000,
    );
    return {
      preparing: [
        ...base.preparing.map(String),
        ...phone.filter((order) => order.status === "accepted").map(preorderLabel),
      ],
      ready: [
        ...base.ready.map(String),
        ...phone
          .filter(
            (order) =>
              order.status === "ready" && now - Date.parse(order.statusAt) <= READY_LINGER_MS,
          )
          .map(preorderLabel),
      ],
    };
  }, [sales, preorders, now]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const known = useRef<Set<string> | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const ready = new Set(board.ready);
    if (known.current) {
      const added = board.ready.filter((number) => !known.current?.has(number));
      if (added.length) {
        setFresh(new Set(added));
        const timer = window.setTimeout(() => setFresh(new Set()), 6000);
        known.current = ready;
        return () => window.clearTimeout(timer);
      }
    }
    known.current = ready;
  }, [board.ready]);

  return (
    <main className="relative flex min-h-0 flex-1 flex-col bg-ink text-pine-ink">
      <header className="flex shrink-0 items-center gap-3 px-6 py-4">
        <img
          src={companyLogo(settings.logo)}
          alt=""
          className="h-12 w-12 rounded-xl bg-white object-contain p-1"
        />
        <h1 className="min-w-0 flex-1 truncate text-2xl font-semibold">{settings.businessName}</h1>
        <button
          type="button"
          onClick={() => setExitOpen(true)}
          className="h-12 rounded-xl px-3 text-sm text-white/50"
        >
          יציאה
        </button>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 pt-0 md:grid-cols-2">
        <Column title="בהכנה" numbers={board.preparing} tone="wait" fresh={new Set()} />
        <Column title="מוכן לאיסוף" numbers={board.ready} tone="ready" fresh={fresh} />
      </div>
      {exitOpen ? (
        <ExitGate
          lock={false}
          accept={(value) => value === settings.code}
          onClose={() => setExitOpen(false)}
          onLeave={() => {
            lock();
            void navigate({ to: "/" });
          }}
        />
      ) : null}
    </main>
  );
}

function Column({
  title,
  numbers,
  tone,
  fresh,
}: {
  title: string;
  numbers: string[];
  tone: "wait" | "ready";
  fresh: Set<string>;
}) {
  return (
    <section
      className={`flex min-h-0 flex-col overflow-hidden rounded-3xl ${tone === "ready" ? "bg-[#12b886]" : "bg-white/10"}`}
    >
      <h2 className="shrink-0 px-6 pt-5 pb-3 text-3xl font-semibold">{title}</h2>
      <div className="min-h-0 flex-1 overflow-hidden px-4 pb-4">
        {numbers.length === 0 ? (
          <p className="px-2 pt-6 text-xl text-white/60">
            {tone === "ready" ? "עוד רגע…" : "אין הזמנות בהכנה"}
          </p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {numbers.slice(0, 24).map((number) => (
              <li
                key={number}
                className={`flex h-24 min-w-28 items-center justify-center rounded-2xl px-4 text-5xl font-bold tabular-nums ${
                  tone === "ready" ? "bg-white text-[#0b7a57]" : "bg-white/10"
                } ${fresh.has(number) ? "board-pop" : ""}`}
              >
                {number}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
