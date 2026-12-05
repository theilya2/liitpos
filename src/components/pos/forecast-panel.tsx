import { useMemo, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Tile } from "@/components/pos/insight-tile";
import {
  forecastDay,
  groupBySupplier,
  reorderSuggestions,
  supplierOrderText,
} from "@/lib/pos/forecast";
import { whatsappHref } from "@/lib/pos/insights";
import { formatILS } from "@/lib/pos/money";
import { openExternal } from "@/lib/pos/native";
import { usePos } from "@/lib/pos/store";
import { selectSuppliers } from "@/lib/pos/suppliers";

export function ForecastPanel() {
  const sales = usePos((state) => state.sales);
  const products = usePos((state) => state.products);
  const suppliers = usePos((state) => selectSuppliers(state.suppliers));
  const businessName = usePos((state) => state.settings.businessName);
  const [offset, setOffset] = useState(0);
  const [cover, setCover] = useState(7);
  const day = useMemo(() => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.getTime();
  }, [offset]);
  const forecast = useMemo(() => forecastDay(sales, day, 4), [sales, day]);
  const groups = useMemo(
    () => groupBySupplier(reorderSuggestions(products, sales, Date.now(), cover), suppliers),
    [products, sales, suppliers, cover],
  );
  const maxHour = Math.max(...forecast.hours.map((row) => row.turnover), 1);

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {[
          [0, "היום"],
          [1, "מחר"],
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
      {forecast.basedOn === 0 ? (
        <p className="rounded-2xl bg-surface p-4 text-sm text-muted ring-1 ring-line">
          אין עדיין מספיק היסטוריה ליום הזה בשבוע. התחזית תופיע אחרי שבוע של מכירות.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Tile label="מחזור צפוי" value={formatILS(forecast.turnover)} strong />
            <Tile label="עסקאות צפויות" value={String(forecast.orders)} />
            <Tile
              label="מגמה"
              value={
                forecast.trend === null ? "—" : `${forecast.trend > 0 ? "+" : ""}${forecast.trend}%`
              }
              tone={forecast.trend === null ? undefined : forecast.trend >= 0 ? "up" : "down"}
              ltr
            />
          </div>
          <p className="text-xs text-muted">
            ממוצע של {forecast.basedOn} ימים מקבילים בשבועות האחרונים. מגמה: שבועיים אחרונים מול
            השבועיים שלפניהם.
          </p>
          <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
            <h2 className="text-base font-semibold">לפי שעה</h2>
            <ul className="mt-2 space-y-1.5">
              {forecast.hours.map((row) => (
                <li key={row.hour} className="flex items-center gap-2 text-sm">
                  <span className="w-12 shrink-0 tabular-nums text-muted">
                    {String(row.hour).padStart(2, "0")}:00
                  </span>
                  <span className="h-3 flex-1 overflow-hidden rounded-full bg-paper">
                    <span
                      className="block h-full rounded-full bg-pine"
                      style={{ width: `${(row.turnover / maxHour) * 100}%` }}
                    />
                  </span>
                  <span className="w-20 shrink-0 text-end tabular-nums">
                    {formatILS(row.turnover)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          {forecast.items.length ? (
            <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
              <h2 className="text-base font-semibold">כמה להכין</h2>
              <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                {forecast.items.slice(0, 18).map((row) => (
                  <li key={row.productId} className="flex justify-between gap-2">
                    <span className="truncate">{row.name}</span>
                    <span className="tabular-nums font-semibold">{Math.ceil(row.qty)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">מה להזמין מספקים</h2>
          <label className="flex items-center gap-2 text-sm text-muted">
            מלאי ל-
            <select
              value={cover}
              onChange={(event) => setCover(Number(event.target.value))}
              className="h-11 rounded-xl bg-paper px-2 ring-1 ring-line"
            >
              {[3, 7, 14, 30].map((value) => (
                <option key={value} value={value}>
                  {value} ימים
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-1 text-xs text-muted">
          לפי קצב המכירה ב-28 הימים האחרונים ונקודת המלאי הנמוך. רק מוצרים עם מעקב מלאי.
        </p>
        {groups.length === 0 ? (
          <p className="mt-3 text-sm text-muted">אין מה להזמין כרגע.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {groups.map((group) => (
              <div
                key={group.supplierId || "none"}
                className="rounded-xl bg-paper p-3 ring-1 ring-line"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold">{group.name}</h3>
                  <button
                    type="button"
                    onClick={() =>
                      openExternal(
                        whatsappHref(supplierOrderText(businessName, group.name, group.rows)),
                      )
                    }
                    className="flex h-11 items-center gap-1.5 rounded-xl bg-[#25d366] px-3 text-sm font-semibold text-white"
                  >
                    <MessageCircle className="size-4" />
                    הזמנה בוואטסאפ
                  </button>
                </div>
                <ul className="mt-2 divide-y divide-line text-sm">
                  {group.rows.map((row) => (
                    <li
                      key={`${row.productId}-${row.variantId ?? ""}`}
                      className="flex items-center gap-2 py-1.5"
                    >
                      <span className="min-w-0 flex-1 truncate">{row.name}</span>
                      <span
                        className={`shrink-0 text-xs ${row.daysLeft !== null && row.daysLeft <= 2 ? "font-semibold text-copper" : "text-muted"}`}
                      >
                        {row.stock} במלאי
                        {row.daysLeft !== null
                          ? ` · ${row.daysLeft === 0 ? "נגמר היום" : `ל-${row.daysLeft} ימים`}`
                          : ""}
                      </span>
                      <span className="w-14 shrink-0 text-end font-semibold tabular-nums">
                        +{row.order}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
