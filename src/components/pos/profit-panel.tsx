import { useEffect, useMemo, useState } from "react";
import { pushToast } from "@/components/pos/toasts";
import { Tile } from "@/components/pos/insight-tile";
import { formatILS, formatWhen, roundMoney } from "@/lib/pos/money";
import {
  DEFAULT_TARGET_MARGIN,
  happyHourPromo,
  listMargin,
  marginRows,
  priceForMargin,
  slowMovers,
} from "@/lib/pos/profit";
import { usePos } from "@/lib/pos/store";
import type { Product } from "@/lib/pos/types";

const TARGET_KEY = "liitpos.targetMargin";

function readTarget(): number {
  try {
    const value = Number(window.localStorage.getItem(TARGET_KEY));
    return Number.isFinite(value) && value > 0 && value < 95 ? value : DEFAULT_TARGET_MARGIN;
  } catch {
    return DEFAULT_TARGET_MARGIN;
  }
}

export function ProfitPanel() {
  const sales = usePos((state) => state.sales);
  const products = usePos((state) => state.products);
  const vatRate = usePos((state) => state.settings.vatRate);
  const promos = usePos((state) => state.settings.promos);
  const upsertProduct = usePos((state) => state.upsertProduct);
  const updateSettings = usePos((state) => state.updateSettings);
  const [days, setDays] = useState(30);
  const [target, setTarget] = useState(DEFAULT_TARGET_MARGIN);
  const [happy, setHappy] = useState<Product | null>(null);
  useEffect(() => setTarget(readTarget()), []);

  const now = Date.now();
  const { rows, missingCost } = useMemo(
    () => marginRows(sales, products, now, days),
    [sales, products, days],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const slow = useMemo(() => slowMovers(sales, products, now, 14), [sales, products]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const revenue = roundMoney(rows.reduce((sum, row) => sum + row.revenue, 0));
  const profit = roundMoney(rows.reduce((sum, row) => sum + row.profit, 0));
  const below = products
    .map((product) => ({ product, margin: listMargin(product, vatRate) }))
    .filter(
      (row): row is { product: Product; margin: number } =>
        row.product.active && row.margin !== null && row.margin < target,
    )
    .sort((a, b) => a.margin - b.margin);

  function changeTarget(value: number) {
    setTarget(value);
    try {
      window.localStorage.setItem(TARGET_KEY, String(value));
    } catch {
      // Not remembered on this device.
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {[7, 30, 90].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setDays(value)}
            className={`h-11 rounded-xl px-4 text-sm ${days === value ? "bg-pine-soft font-semibold text-pine" : "bg-surface ring-1 ring-line"}`}
          >
            {value} ימים
          </button>
        ))}
        <label className="ms-auto flex items-center gap-2 text-sm text-muted">
          יעד רווח
          <select
            value={target}
            onChange={(event) => changeTarget(Number(event.target.value))}
            className="h-11 rounded-xl bg-surface px-2 ring-1 ring-line"
          >
            {[20, 25, 30, 40, 50, 60, 70].map((value) => (
              <option key={value} value={value}>
                {value}%
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Tile label="הכנסות לפני מע״מ" value={formatILS(revenue)} />
        <Tile label="רווח גולמי" value={formatILS(profit)} strong />
        <Tile
          label="אחוז רווח"
          value={revenue > 0 ? `${Math.round((profit / revenue) * 100)}%` : "—"}
        />
      </div>
      <p className="text-xs text-muted">
        מחושב רק על מוצרים שיש להם עלות. העלות בכרטיס המוצר נחשבת לפני מע״מ, והמחיר כולל מע״מ.
      </p>

      {below.length ? (
        <section className="rounded-2xl bg-surface p-4 ring-1 ring-copper">
          <h2 className="text-base font-semibold">מתחת ליעד הרווח · {below.length}</h2>
          <ul className="mt-2 divide-y divide-line">
            {below.slice(0, 12).map(({ product, margin }) => {
              const suggested = priceForMargin(product.cost ?? 0, target, vatRate);
              return (
                <li key={product.id} className="flex flex-wrap items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{product.name}</p>
                    <p className="text-xs text-muted">
                      מחיר {formatILS(product.price)} · עלות {formatILS(product.cost ?? 0)} ·{" "}
                      <span className="text-copper">
                        <span dir="ltr">{margin}%</span> רווח
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      upsertProduct({ ...product, price: suggested });
                      pushToast(`${product.name}: מחיר עודכן ל-${formatILS(suggested)}`);
                    }}
                    className="h-11 rounded-xl bg-pine-soft px-3 text-sm font-semibold text-pine"
                  >
                    מחיר {formatILS(suggested)}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
        <h2 className="text-base font-semibold">רווח לפי מוצר</h2>
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-muted">אין עדיין מכירות של מוצרים עם עלות בתקופה.</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 text-start font-normal">מוצר</th>
                <th className="py-1 text-end font-normal">כמות</th>
                <th className="py-1 text-end font-normal">רווח</th>
                <th className="py-1 text-end font-normal">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.slice(0, 30).map((row) => (
                <tr key={row.productId}>
                  <td className="max-w-40 truncate py-2">{row.name}</td>
                  <td className="py-2 text-end tabular-nums">{row.qty}</td>
                  <td className="py-2 text-end tabular-nums">{formatILS(row.profit)}</td>
                  <td
                    className={`py-2 text-end tabular-nums ${row.margin < target ? "font-semibold text-copper" : ""}`}
                  >
                    <span dir="ltr">{row.margin}%</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {missingCost.length ? (
        <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
          <h2 className="text-base font-semibold">חסרה עלות · {missingCost.length}</h2>
          <p className="mt-1 text-xs text-muted">
            מוכרים אותם, אבל אי אפשר לדעת כמה מרוויחים. מקלידים עלות לפני מע״מ ושומרים.
          </p>
          <ul className="mt-2 divide-y divide-line">
            {missingCost.slice(0, 12).map((row) => {
              const item = byId.get(row.productId);
              return item ? (
                <CostRow
                  key={row.productId}
                  product={item}
                  onSave={(cost) => upsertProduct({ ...item, cost })}
                />
              ) : null;
            })}
          </ul>
        </section>
      ) : null}

      <section className="rounded-2xl bg-surface p-4 ring-1 ring-line">
        <h2 className="text-base font-semibold">לא נמכרו 14 יום · {slow.length}</h2>
        <p className="mt-1 text-xs text-muted">
          «שעה שמחה» מוסיפה מבצע אחוזים בשעות שתבחרו. אפשר לערוך או לכבות אותו במבצעים.
        </p>
        {slow.length === 0 ? (
          <p className="mt-2 text-sm text-muted">כל המוצרים הפעילים נמכרו לאחרונה.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {slow.slice(0, 15).map((row) => {
              const item = byId.get(row.productId);
              return (
                <li key={row.productId} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{row.name}</p>
                    <p className="text-xs text-muted">
                      {row.lastSold ? `נמכר לאחרונה ${formatWhen(row.lastSold)}` : "לא נמכר אף פעם"}
                      {row.stock ? ` · ${row.stock} במלאי` : ""}
                      {row.tiedUp ? ` · ${formatILS(row.tiedUp)} תקועים` : ""}
                    </p>
                  </div>
                  {item ? (
                    <button
                      type="button"
                      onClick={() => setHappy(item)}
                      className="h-11 shrink-0 rounded-xl bg-paper px-3 text-sm ring-1 ring-line"
                    >
                      שעה שמחה
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {happy ? (
        <HappyHourSheet
          product={happy}
          onClose={() => setHappy(null)}
          onSave={(percent, startTime, endTime) => {
            updateSettings({
              promos: [
                ...(promos ?? []),
                happyHourPromo({ product: happy, percent, startTime, endTime }),
              ],
            });
            pushToast(`נוסף מבצע: ${percent}% על ${happy.name} בין ${startTime} ל-${endTime}`);
            setHappy(null);
          }}
        />
      ) : null}
    </div>
  );
}

function CostRow({ product, onSave }: { product: Product; onSave: (cost: number) => void }) {
  const [value, setValue] = useState("");
  const cost = Number(value.replace(",", "."));
  const valid = Number.isFinite(cost) && cost > 0 && cost < 100_000;
  return (
    <li className="flex items-center gap-2 py-2">
      <span className="min-w-0 flex-1 truncate">{product.name}</span>
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        inputMode="decimal"
        dir="ltr"
        placeholder="עלות"
        aria-label={`עלות ${product.name}`}
        className="h-11 w-24 rounded-xl bg-paper px-2 text-center tabular-nums ring-1 ring-line"
      />
      <button
        type="button"
        disabled={!valid}
        onClick={() => {
          onSave(roundMoney(cost));
          pushToast(`נשמרה עלות ל${product.name}`);
        }}
        className="h-11 rounded-xl bg-pine px-3 text-sm font-semibold text-pine-ink disabled:opacity-40"
      >
        שמירה
      </button>
    </li>
  );
}

function HappyHourSheet({
  product,
  onClose,
  onSave,
}: {
  product: Product;
  onClose: () => void;
  onSave: (percent: number, start: string, end: string) => void;
}) {
  const [percent, setPercent] = useState(20);
  const [start, setStart] = useState("17:00");
  const [end, setEnd] = useState("19:00");
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="שעה שמחה"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl bg-surface p-5 sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="text-lg font-semibold">שעה שמחה · {product.name}</h2>
        <p className="mt-1 text-sm text-muted">
          מחיר רגיל {formatILS(product.price)}. במבצע:{" "}
          {formatILS(roundMoney(product.price * (1 - percent / 100)))}
        </p>
        <div className="mt-4 flex gap-2">
          {[10, 20, 30, 50].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setPercent(value)}
              className={`h-12 flex-1 rounded-xl text-sm ${percent === value ? "bg-pine font-semibold text-pine-ink" : "bg-paper ring-1 ring-line"}`}
            >
              {value}%
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="text-sm text-muted">
            משעה
            <input
              type="time"
              value={start}
              onChange={(event) => setStart(event.target.value)}
              className="mt-1 h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line"
            />
          </label>
          <label className="text-sm text-muted">
            עד שעה
            <input
              type="time"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              className="mt-1 h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line"
            />
          </label>
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-12 flex-1 rounded-2xl bg-paper ring-1 ring-line"
          >
            ביטול
          </button>
          <button
            type="button"
            disabled={!start || !end || start >= end}
            onClick={() => onSave(percent, start, end)}
            className="h-12 flex-1 rounded-2xl bg-pine font-semibold text-pine-ink disabled:opacity-40"
          >
            הוספת מבצע
          </button>
        </div>
      </div>
    </div>
  );
}
