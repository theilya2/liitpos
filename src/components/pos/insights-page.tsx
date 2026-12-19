import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, MessageCircle } from "lucide-react";
import { PageHeader } from "@/components/pos/shell";
import { Tile } from "@/components/pos/insight-tile";
import {
  compareBranches,
  daySummary,
  findAnomalies,
  summaryText,
  whatsappHref,
} from "@/lib/pos/insights";
import { formatILS } from "@/lib/pos/money";
import { openExternal } from "@/lib/pos/native";
import { usePos } from "@/lib/pos/store";
import type { Branch } from "@/lib/pos/types";
import { ProfitPanel } from "@/components/pos/profit-panel";
import { ForecastPanel } from "@/components/pos/forecast-panel";
import { AskPanel } from "@/components/pos/ask-panel";

const TABS = [
  ["today", "היום"],
  ["alerts", "חריגות"],
  ["profit", "רווחיות"],
  ["forecast", "תחזית והזמנות"],
  ["ask", "שאלות"],
  ["branches", "סניפים"],
] as const;

type Tab = (typeof TABS)[number][0];

const OWNER_PHONE_KEY = "liitpos.ownerWhatsapp";

function readOwnerPhone(): string {
  try {
    return window.localStorage.getItem(OWNER_PHONE_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeOwnerPhone(value: string) {
  try {
    window.localStorage.setItem(OWNER_PHONE_KEY, value);
  } catch {
    // Storage blocked: the number just is not remembered.
  }
}

export function InsightsPage() {
  const [tab, setTab] = useState<Tab>("today");
  return (
    <div className="scroll-pane page-sheet min-h-0 flex-1">
      <PageHeader
        title="תובנות"
        subtitle="סיכום יומי, חריגות, רווחיות, תחזית והשוואת סניפים. מחושב מהנתונים בקופה."
      />
      <div className="px-3 pb-6">
        <div role="tablist" className="-mx-3 mb-3 flex gap-2 overflow-x-auto px-3 pb-1">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`h-11 shrink-0 rounded-full px-4 text-sm ${tab === id ? "bg-pine font-semibold text-pine-ink" : "bg-surface ring-1 ring-line"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "today" ? <TodayPanel /> : null}
        {tab === "alerts" ? <AlertsPanel /> : null}
        {tab === "profit" ? <ProfitPanel /> : null}
        {tab === "forecast" ? <ForecastPanel /> : null}
        {tab === "ask" ? <AskPanel /> : null}
        {tab === "branches" ? <BranchesPanel /> : null}
      </div>
    </div>
  );
}

function TodayPanel() {
  const sales = usePos((state) => state.sales);
  const businessName = usePos((state) => state.settings.businessName);
  const [offset, setOffset] = useState(0);
  const [phone, setPhone] = useState("");
  useEffect(() => setPhone(readOwnerPhone()), []);
  const day = useMemo(() => {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    return date.getTime();
  }, [offset]);
  const summary = useMemo(() => daySummary(sales, day), [sales, day]);
  const text = summaryText(summary, businessName);

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {[
          [0, "היום"],
          [1, "אתמול"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setOffset(Number(value))}
            className={`h-11 rounded-xl px-4 text-sm ${offset === value ? "bg-pine-soft font-semibold text-pine" : "bg-surface ring-1 ring-line"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="מחזור" value={formatILS(summary.turnover)} strong />
        <Tile
          label="לעומת שבוע שעבר"
          value={
            summary.vsLastWeek === null
              ? "—"
              : `${summary.vsLastWeek > 0 ? "+" : ""}${summary.vsLastWeek}%`
          }
          tone={summary.vsLastWeek === null ? undefined : summary.vsLastWeek >= 0 ? "up" : "down"}
          ltr
        />
        <Tile label="עסקאות" value={String(summary.count)} />
        <Tile label="ממוצע לעסקה" value={formatILS(summary.average)} />
      </div>
      <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
        <h2 className="text-base font-semibold">סיכום לוואטסאפ</h2>
        <pre
          className="mt-2 rounded-xl bg-paper p-3 text-sm leading-relaxed whitespace-pre-wrap ring-1 ring-line"
          dir="rtl"
        >
          {text}
        </pre>
        <label className="mt-3 block">
          <span className="mb-1 block text-sm text-muted">
            לשלוח למספר (לא חובה. ריק = בוחרים איש קשר בוואטסאפ)
          </span>
          <input
            value={phone}
            onChange={(event) => {
              const value = event.target.value.replace(/[^\d+\- ]/g, "").slice(0, 16);
              setPhone(value);
              writeOwnerPhone(value);
            }}
            type="tel"
            inputMode="numeric"
            dir="ltr"
            placeholder="050-0000000"
            className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line tabular-nums"
          />
        </label>
        <button
          type="button"
          onClick={() => openExternal(whatsappHref(text, phone))}
          className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#25d366] font-semibold text-white"
        >
          <MessageCircle className="size-5" />
          שליחה בוואטסאפ
        </button>
      </section>
    </div>
  );
}

function AlertsPanel() {
  const sales = usePos((state) => state.sales);
  const drawerOpens = usePos((state) => state.drawerOpens);
  const zReports = usePos((state) => state.zReports);
  const [days, setDays] = useState(7);
  const list = useMemo(
    () => findAnomalies({ sales, drawerOpens: drawerOpens ?? [], zReports, now: Date.now(), days }),
    [sales, drawerOpens, zReports, days],
  );
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {[7, 30].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setDays(value)}
            className={`h-11 rounded-xl px-4 text-sm ${days === value ? "bg-pine-soft font-semibold text-pine" : "bg-surface ring-1 ring-line"}`}
          >
            {value} ימים
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="flex items-center gap-2 rounded-2xl bg-surface p-4 text-sm ring-1 ring-line">
          <CheckCircle2 className="size-5 text-[#12b886]" />
          לא נמצאו חריגות בתקופה.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((item) => (
            <li
              key={item.id}
              className={`flex gap-3 rounded-2xl bg-surface p-4 ring-1 ${item.level === "warn" ? "ring-copper" : "ring-line"}`}
            >
              {item.level === "warn" ? (
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-copper" />
              ) : (
                <Info className="mt-0.5 size-5 shrink-0 text-muted" />
              )}
              <div>
                <p className="font-semibold">{item.title}</p>
                <p className="text-sm text-muted">{item.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-pretty text-muted">
        נבדק: הפרש של ₪20 ומעלה בספירת Z, 10% ביטולים ומעלה, הנחה של 25% ומעלה, זיכויים גדולים
        ופתיחת מגירה בלי מכירה סמוכה. חריגה היא סיבה לבדוק, לא הוכחה.
      </p>
    </div>
  );
}

function BranchesPanel() {
  const stores = usePos((state) => state.stores);
  const activeStoreId = usePos((state) => state.activeStoreId);
  const sales = usePos((state) => state.sales);
  const settings = usePos((state) => state.settings);
  const [days, setDays] = useState(7);
  const rows = useMemo(() => {
    const live = stores.map((branch) =>
      branch.id === activeStoreId ? ({ ...branch, sales, settings } as Branch) : branch,
    );
    return compareBranches(live, Date.now(), days);
  }, [stores, activeStoreId, sales, settings, days]);
  const max = Math.max(...rows.map((row) => row.turnover), 1);
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {[7, 30].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setDays(value)}
            className={`h-11 rounded-xl px-4 text-sm ${days === value ? "bg-pine-soft font-semibold text-pine" : "bg-surface ring-1 ring-line"}`}
          >
            {value} ימים
          </button>
        ))}
      </div>
      {rows.length < 2 ? (
        <p className="rounded-2xl bg-surface p-4 text-sm text-muted ring-1 ring-line">
          יש כרגע סניף אחד. סניפים נוספים יופיעו כאן להשוואה.
        </p>
      ) : null}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-2xl bg-surface p-4 ring-1 ring-line">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">{row.name}</span>
              <span className="tabular-nums">{formatILS(row.turnover)}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-paper">
              <div
                className="h-full rounded-full bg-pine"
                style={{ width: `${(row.turnover / max) * 100}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted">
              {row.count} עסקאות · ממוצע {formatILS(row.average)} ·{" "}
              {row.change === null ? (
                "אין נתון לתקופה הקודמת"
              ) : (
                <span className={row.change >= 0 ? "text-[#0b7a57]" : "text-copper"}>
                  <span dir="ltr">{`${row.change > 0 ? "+" : ""}${row.change}%`}</span> מהתקופה
                  הקודמת
                </span>
              )}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
