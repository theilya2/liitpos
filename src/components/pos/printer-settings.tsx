import { SettingSwitch } from "@/components/pos/setting-switch";
import { ModalFrame } from "@/components/pos/modal-frame";
import { useEffect, useMemo, useState } from "react";
import { askUsbPermission, printTestTo, readUsbPrinters } from "@/lib/pos/receipt-io";
import { hasNetPrint, hasUsbPrint } from "@/lib/pos/native";
import { detectCustomerDisplay } from "@/lib/pos/customer-display";
import { receiptDeliveryOf, type UsbPrinterInfo } from "@/lib/pos/printer";
import {
  DEFAULT_NET_PORT,
  ROLE_LABEL,
  effectivePrinters,
  newPrinterId,
  sharedPrintersOf,
  storedPrinter,
  printerAddress,
  validHost,
  validPort,
  type PrinterConfig,
  type PrinterRole,
} from "@/lib/pos/printers";
import { usePrinters } from "@/lib/pos/printer-store";
import type { ReceiptDelivery } from "@/lib/pos/types";
import { usePos } from "@/lib/pos/store";

const ROLE_ORDER: PrinterRole[] = ["receipt", "kitchen", "z"];
const NAME_PRESETS = ["קבלות", "מטבח", "בר"];

function chip(active: boolean): string {
  return `min-h-12 rounded-xl px-3 text-sm font-medium ${active ? "bg-pine text-pine-ink" : "bg-paper ring-1 ring-line"}`;
}

function blankPrinter(existing: PrinterConfig[]): PrinterConfig {
  const hasReceipt = existing.some((printer) => printer.roles.includes("receipt"));
  return {
    id: newPrinterId(),
    label: hasReceipt ? "מטבח" : "קבלות",
    kind: hasReceipt ? "network" : "usb",
    usbName: "",
    usbPath: "",
    host: "",
    port: DEFAULT_NET_PORT,
    paperMm: 80,
    roles: hasReceipt ? ["kitchen"] : ["receipt"],
    categories: [],
    drawer: !existing.some((printer) => printer.drawer) && !hasReceipt,
    shared: hasReceipt,
  };
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
}

export function PrinterSettings() {
  const settings = usePos((state) => state.settings);
  const updateSettings = usePos((state) => state.updateSettings);
  const stored = usePrinters((state) => state.stored);
  const skipped = usePrinters((state) => state.skipped);
  const health = usePrinters((state) => state.health);
  const save = usePrinters((state) => state.save);
  const setSkipped = usePrinters((state) => state.setSkipped);
  const local = useMemo(() => effectivePrinters(stored, { ...settings, printers: [] }), [stored, settings]);
  const shared = useMemo(() => sharedPrintersOf(settings), [settings]);
  const inUse = useMemo(() => effectivePrinters(stored, settings, skipped), [stored, settings, skipped]);
  const all = [...local, ...shared];
  const [editing, setEditing] = useState<PrinterConfig | null>(null);
  const [testing, setTesting] = useState("");
  const [notes, setNotes] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [secondScreen, setSecondScreen] = useState<boolean | null>(null);
  const delivery = receiptDeliveryOf(settings);
  const customerOn = settings.customerScreen !== false;
  const drawer = settings.openDrawer !== false;
  const native = hasUsbPrint();

  useEffect(() => {
    void detectCustomerDisplay().then(setSecondScreen);
  }, []);

  function chooseDelivery(next: ReceiptDelivery) {
    updateSettings({ receiptDelivery: next, autoPrint: next === "print" });
  }

  function upsert(list: PrinterConfig[], next: PrinterConfig): PrinterConfig[] {
    const index = list.findIndex((printer) => printer.id === next.id);
    if (index === -1) return [...list, next];
    return list.map((printer) => (printer.id === next.id ? next : printer));
  }

  /** A shared printer goes to the business settings, the rest stay on this device. */
  function store(next: PrinterConfig) {
    const clean = storedPrinter(next);
    const wasLocal = local.some((printer) => printer.id === next.id);
    const wasShared = shared.some((printer) => printer.id === next.id);
    if (next.shared) {
      updateSettings({ printers: upsert(shared.map(storedPrinter), { ...clean, drawer: false }) });
      if (wasLocal) save(local.filter((printer) => printer.id !== next.id));
      return;
    }
    const others = local.map((printer) => (next.drawer ? { ...printer, drawer: false } : printer));
    save(upsert(others, clean));
    if (wasShared) updateSettings({ printers: shared.filter((printer) => printer.id !== next.id).map(storedPrinter) });
  }

  function remove(printer: PrinterConfig) {
    if (printer.shared) updateSettings({ printers: shared.filter((item) => item.id !== printer.id).map(storedPrinter) });
    else save(local.filter((item) => item.id !== printer.id));
  }

  async function test(printer: PrinterConfig) {
    setTesting(printer.id);
    setNotes((current) => ({ ...current, [printer.id]: { ok: true, text: "שולחים דף ניסיון…" } }));
    const result = await printTestTo(printer);
    setNotes((current) => ({ ...current, [printer.id]: { ok: result.ok, text: result.message } }));
    setTesting("");
  }

  const noReceipt = !inUse.some((printer) => printer.roles.includes("receipt"));

  function card(printer: PrinterConfig) {
    const last = health[printer.id];
    const note = notes[printer.id];
    const off = printer.shared === true && skipped.includes(printer.id);
    return (
      <li key={printer.id} className="space-y-2 rounded-xl bg-paper p-3 ring-1 ring-line">
        <div className="min-w-0">
          <p className="text-base font-semibold">{printer.label}</p>
          <p className="text-sm text-muted" dir="auto">
            {printerAddress(printer)} · {printer.paperMm} מ״מ{printer.drawer ? " · מגירה" : ""}
          </p>
          <p className="text-sm">{printer.roles.length ? printer.roles.map((role) => ROLE_LABEL[role]).join(" · ") : "לא מדפיסה כלום עדיין"}</p>
        </div>
        {printer.shared ? (
          <SettingSwitch
            label="בשימוש בקופה הזו"
            hint={off ? "הקופה הזו לא מדפיסה אליה. שאר הקופות כן." : undefined}
            checked={!off}
            onChange={(next) => setSkipped(printer.id, !next)}
          />
        ) : null}
        {note ? (
          <p className={`text-sm ${note.ok ? "text-muted" : "text-copper"}`}>{note.text}</p>
        ) : last && !last.ok ? (
          <p className="text-sm text-copper">
            {formatTime(last.at)}: {last.message}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={testing === printer.id} onClick={() => void test(printer)} className="min-h-12 rounded-xl bg-surface px-3 text-sm font-medium ring-1 ring-line disabled:opacity-50">
            {testing === printer.id ? "מדפיסים…" : "הדפסת ניסיון"}
          </button>
          <button type="button" onClick={() => setEditing(printer)} className="min-h-12 rounded-xl bg-surface px-3 text-sm font-medium ring-1 ring-line">
            עריכה
          </button>
        </div>
      </li>
    );
  }

  return (
    <section className="space-y-3 rounded-2xl bg-surface p-4 ring-1 ring-line">
      <div>
        <h2 className="text-base font-semibold">מדפסות והדפסה</h2>
        <p className="mt-1 text-sm text-pretty text-muted">
          לכל קופה אפשר לחבר כמה מדפסות, ב-USB או ברשת, ולבחור מה כל אחת מדפיסה. מדפסת רשת אפשר לשתף עם כל הקופות בעסק.
        </p>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium">קבלה מודפסת או דיגיטלית?</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {([
            ["print", "תמיד מודפסת"],
            ["ask", "תמיד לשאול"],
            ["digital", "דיגיטלית בלבד"],
          ] as const).map(([mode, label]) => (
            <button key={mode} type="button" aria-pressed={delivery === mode} onClick={() => chooseDelivery(mode)} className={chip(delivery === mode)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <SettingSwitch
        label="מסך לקוח"
        hint={secondScreen ? "זוהה מסך נוסף." : "לא זוהה מסך נוסף, ולכן כרגע לא יוצג כלום."}
        checked={customerOn}
        onChange={(next) => updateSettings({ customerScreen: next })}
      />
      <SettingSwitch
        label="פתיחת מגירה אוטומטית בתשלום במזומן"
        hint="המגירה נפתחת דרך המדפסת שהמגירה מחוברת אליה."
        checked={drawer}
        onChange={(next) => updateSettings({ openDrawer: next })}
      />

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">מדפסות של הקופה הזו</h3>
        <p className="text-sm text-muted">מדפסות USB, ומדפסות רשת שרק הקופה הזו משתמשת בהן.</p>
        {local.length === 0 ? (
          <p className="rounded-xl bg-paper p-3 text-sm text-muted ring-1 ring-line">אין מדפסות שמחוברות רק לקופה הזו.</p>
        ) : (
          <ul className="space-y-2">{local.map(card)}</ul>
        )}
        <h3 className="pt-2 text-sm font-semibold">מדפסות משותפות לכל הקופות בעסק</h3>
        <p className="text-sm text-muted">מדפסת רשת שמגדירים כאן פעם אחת מגיעה לכל הקופות והקיוסקים של העסק בסנכרון הבא.</p>
        {shared.length === 0 ? (
          <p className="rounded-xl bg-paper p-3 text-sm text-muted ring-1 ring-line">אין עדיין מדפסות משותפות.</p>
        ) : (
          <ul className="space-y-2">{shared.map(card)}</ul>
        )}
        {noReceipt ? <p className="text-sm text-copper">אף מדפסת לא מסומנת לקבלות, אז קבלות ייפתחו בחלון ההדפסה של המערכת.</p> : null}
        <button type="button" onClick={() => setEditing(blankPrinter(all))} className="min-h-12 w-full rounded-xl bg-pine px-3 text-sm font-semibold text-pine-ink">
          הוספת מדפסת
        </button>
        {native ? null : (
          <p className="text-sm text-muted">
            בדפדפן הקבלות נפתחות בחלון ההדפסה של המערכת. מדפסות USB ורשת עובדות באפליקציה של Liitpos.
          </p>
        )}
      </div>

      {editing ? (
        <PrinterEditor
          key={editing.id}
          initial={editing}
          isNew={!all.some((printer) => printer.id === editing.id)}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            store(next);
            setEditing(null);
          }}
          onDelete={() => {
            remove(editing);
            setEditing(null);
          }}
        />
      ) : null}
    </section>
  );
}

function PrinterEditor({
  initial,
  isNew,
  onClose,
  onSave,
  onDelete,
}: {
  initial: PrinterConfig;
  isNew: boolean;
  onClose: () => void;
  onSave: (printer: PrinterConfig) => void;
  onDelete: () => void;
}) {
  const categories = usePos((state) => state.categories);
  const [draft, setDraft] = useState<PrinterConfig>(initial);
  const [portText, setPortText] = useState(String(initial.port));
  const [usbDevices, setUsbDevices] = useState<UsbPrinterInfo[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const usbAvailable = hasUsbPrint();
  const netAvailable = hasNetPrint();

  function refreshUsb() {
    setUsbDevices(readUsbPrinters());
  }

  useEffect(() => {
    refreshUsb();
    const onUsb = () => refreshUsb();
    window.addEventListener("liitpos-usb", onUsb);
    return () => window.removeEventListener("liitpos-usb", onUsb);
  }, []);

  function patch(next: Partial<PrinterConfig>) {
    setDraft((current) => ({ ...current, ...next }));
    setError("");
    setNote(null);
  }

  function toggleRole(role: PrinterRole) {
    patch({ roles: draft.roles.includes(role) ? draft.roles.filter((item) => item !== role) : ROLE_ORDER.filter((item) => item === role || draft.roles.includes(item)) });
  }

  function toggleCategory(id: string) {
    patch({ categories: draft.categories.includes(id) ? draft.categories.filter((item) => item !== id) : [...draft.categories, id] });
  }

  /** The draft as it would be saved, or an error line. */
  function checked(): PrinterConfig | string {
    const label = draft.label.trim().slice(0, 24);
    if (!label) return "צריך שם למדפסת, למשל קבלות או מטבח.";
    if (!draft.roles.length) return "בוחרים לפחות דבר אחד שהמדפסת מדפיסה.";
    if (draft.kind === "network") {
      const host = draft.host.trim();
      if (!validHost(host)) return "כתובת המדפסת לא תקינה. כותבים כתובת IP כמו 192.168.1.50.";
      const port = Number(portText.trim());
      if (!validPort(port)) return "הפורט צריך להיות מספר בין 1 ל-65535. ברוב המדפסות זה 9100.";
      return { ...draft, label, host, port, usbName: "", usbPath: "", drawer: draft.shared ? false : draft.drawer };
    }
    return { ...draft, label, host: "", port: DEFAULT_NET_PORT, shared: false };
  }

  async function testDraft() {
    const ready = checked();
    if (typeof ready === "string") {
      setError(ready);
      return;
    }
    setBusy(true);
    setNote({ ok: true, text: "שולחים דף ניסיון…" });
    const result = await printTestTo(ready);
    setNote({ ok: result.ok, text: result.message });
    setBusy(false);
  }

  return (
    <ModalFrame
      onClose={onClose}
      label={isNew ? "מדפסת חדשה" : `עריכת ${initial.label}`}
      onSubmit={(event) => {
        event.preventDefault();
        const ready = checked();
        if (typeof ready === "string") setError(ready);
        else onSave(ready);
      }}
      className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-surface p-4 sm:rounded-3xl"
    >
      <h2 className="mb-3 pe-14 text-lg font-semibold">{isNew ? "מדפסת חדשה" : `עריכת ${initial.label}`}</h2>

      <div className="space-y-4">
        <div>
          <p className="mb-2 text-sm font-medium">שם</p>
          <div className="mb-2 grid grid-cols-3 gap-2">
            {NAME_PRESETS.map((name) => (
              <button key={name} type="button" aria-pressed={draft.label === name} onClick={() => patch({ label: name })} className={chip(draft.label === name)}>
                {name}
              </button>
            ))}
          </div>
          <input value={draft.label} onChange={(event) => patch({ label: event.target.value })} maxLength={24} aria-label="שם המדפסת" className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line" />
        </div>

        <div>
          <p className="mb-2 text-sm font-medium">חיבור</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" aria-pressed={draft.kind === "usb"} onClick={() => patch({ kind: "usb" })} className={chip(draft.kind === "usb")}>
              כבל USB
            </button>
            <button type="button" aria-pressed={draft.kind === "network"} onClick={() => patch({ kind: "network" })} className={chip(draft.kind === "network")}>
              רשת (Wi-Fi או כבל רשת)
            </button>
          </div>
        </div>

        {draft.kind === "usb" ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">איזו מדפסת USB</p>
              {usbAvailable ? (
                <button type="button" onClick={refreshUsb} className="h-12 rounded-xl bg-paper px-3 text-sm ring-1 ring-line">
                  רענון
                </button>
              ) : null}
            </div>
            <button type="button" aria-pressed={!draft.usbName && !draft.usbPath} onClick={() => patch({ usbName: "", usbPath: "" })} className={`w-full text-start ${chip(!draft.usbName && !draft.usbPath)}`}>
              המדפסת הראשונה שמחוברת
            </button>
            {draft.usbName && !usbDevices.some((device) => device.name.trim() === draft.usbName) ? (
              <p className="text-sm text-muted">נבחרה המדפסת {draft.usbName}, והיא לא מחוברת כרגע.</p>
            ) : null}
            {usbAvailable ? (
              usbDevices.length === 0 ? (
                <p className="text-sm text-muted">לא נמצאה מדפסת. מחברים אותה בכבל USB ולוחצים רענון.</p>
              ) : (
                <ul className="space-y-2">
                  {usbDevices.map((device) => {
                    const name = device.name.trim();
                    const chosen = Boolean(name) && draft.usbName === name;
                    return (
                      <li key={device.deviceName} className="space-y-2">
                        <button
                          type="button"
                          aria-pressed={chosen}
                          onClick={() => patch({ usbName: name, usbPath: device.deviceName })}
                          className={`block w-full py-2 text-start ${chip(chosen)}`}
                        >
                          <span className="block">{name || "מדפסת בלי שם"}</span>
                          <span className="block text-xs opacity-80" dir="ltr">
                            {device.deviceName}
                            {device.hasPermission ? "" : " · אין הרשאה"}
                          </span>
                        </button>
                        {device.hasPermission ? null : (
                          <button
                            type="button"
                            onClick={() => {
                              setNote({ ok: true, text: "ממתינים לאישור USB…" });
                              void askUsbPermission(device.deviceName).then((granted) => {
                                refreshUsb();
                                setNote(granted ? { ok: true, text: "ההרשאה נשמרה." } : { ok: false, text: "ההרשאה לא אושרה. אפשר לנסות שוב." });
                              });
                            }}
                            className="min-h-12 w-full rounded-xl bg-surface px-3 text-sm font-medium ring-1 ring-line"
                          >
                            אישור חיבור
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )
            ) : (
              <p className="text-sm text-muted">מדפסת USB עובדת באפליקציה של Liitpos.</p>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">כתובת IP של המדפסת</span>
              <input
                value={draft.host}
                onChange={(event) => patch({ host: event.target.value.replace(/[^0-9A-Za-z.-]/g, "") })}
                inputMode="decimal"
                dir="ltr"
                placeholder="192.168.1.50"
                autoComplete="off"
                className="h-12 w-full rounded-xl bg-paper px-3 tabular-nums ring-1 ring-line"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">פורט</span>
              <input
                value={portText}
                onChange={(event) => {
                  setPortText(event.target.value.replace(/\D/g, "").slice(0, 5));
                  setError("");
                }}
                inputMode="numeric"
                dir="ltr"
                className="h-12 w-full rounded-xl bg-paper px-3 tabular-nums ring-1 ring-line"
              />
            </label>
            <SettingSwitch
              label="משותפת לכל הקופות בעסק"
              hint={draft.shared ? "כל הקופות והקיוסקים של העסק ישתמשו בה." : "רק הקופה הזו תשתמש בה."}
              checked={draft.shared === true}
              onChange={(next) => patch({ shared: next, ...(next ? { drawer: false } : {}) })}
            />
            <p className="text-sm text-muted">
              המדפסת והקופות צריכות להיות באותה רשת. ברוב המדפסות מחזיקים את כפתור FEED בזמן ההדלקה, ונדפס דף עם הכתובת. כדאי לקבוע לה כתובת קבועה בנתב.
            </p>
            {netAvailable ? null : <p className="text-sm text-copper">מדפסת רשת עובדת רק באפליקציה של Liitpos. בדפדפן אי אפשר להדפיס אליה.</p>}
          </div>
        )}

        <div>
          <p className="mb-2 text-sm font-medium">רוחב נייר</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="רוחב נייר">
            {([58, 80] as const).map((width) => (
              <button key={width} type="button" aria-pressed={draft.paperMm === width} onClick={() => patch({ paperMm: width })} className={chip(draft.paperMm === width)}>
                {width} מ״מ
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium">מה היא מדפיסה</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {ROLE_ORDER.map((role) => (
              <button key={role} type="button" aria-pressed={draft.roles.includes(role)} onClick={() => toggleRole(role)} className={chip(draft.roles.includes(role))}>
                {ROLE_LABEL[role]}
              </button>
            ))}
          </div>
          {draft.roles.includes("receipt") ? <p className="mt-2 text-sm text-muted">כשיש כמה מדפסות קבלות, הקבלה יוצאת בראשונה שעובדת והבאות משמשות גיבוי.</p> : null}
        </div>

        {draft.roles.includes("kitchen") ? (
          <div>
            <p className="mb-1 text-sm font-medium">אילו פריטים יוצאים בכרטיס המטבח</p>
            <p className="mb-2 text-sm text-muted">
              כרטיס יוצא לכל הזמנה שמגיעה למסך המטבח: הזמנות קיוסק, והזמנות קופה כשההגדרה "לשלוח למטבח גם הזמנות מהקופה" פועלת.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={draft.categories.length === 0} onClick={() => patch({ categories: [] })} className={chip(draft.categories.length === 0)}>
                כל הקטגוריות
              </button>
              {categories.map((category) => (
                <button key={category.id} type="button" aria-pressed={draft.categories.includes(category.id)} onClick={() => toggleCategory(category.id)} className={chip(draft.categories.includes(category.id))}>
                  {category.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {draft.kind === "network" && draft.shared ? (
          <p className="text-sm text-muted">מגירת כסף מחברים רק למדפסת של קופה אחת, לא למדפסת משותפת.</p>
        ) : (
          <SettingSwitch
            label="מגירת הכסף מחוברת למדפסת הזו"
            hint="רק מדפסת אחת בקופה פותחת את המגירה."
            checked={draft.drawer}
            onChange={(next) => patch({ drawer: next })}
          />
        )}

        {error ? <p className="text-sm text-copper">{error}</p> : null}
        {note ? <p className={`text-sm ${note.ok ? "text-muted" : "text-copper"}`}>{note.text}</p> : null}

        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={busy} onClick={() => void testDraft()} className="min-h-12 rounded-2xl bg-paper px-3 text-sm font-medium ring-1 ring-line disabled:opacity-50">
            {busy ? "מדפיסים…" : "הדפסת ניסיון"}
          </button>
          <button type="submit" className="min-h-12 rounded-2xl bg-pine px-3 font-semibold text-pine-ink">
            שמירה
          </button>
        </div>
        {isNew ? (
          <button type="button" onClick={onClose} className="min-h-12 w-full rounded-2xl bg-paper px-3 text-sm ring-1 ring-line">
            ביטול
          </button>
        ) : (
          <button
            type="button"
            onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}
            className={`min-h-12 w-full rounded-2xl px-3 text-sm font-medium ${confirmDelete ? "bg-copper text-white" : "bg-paper text-copper ring-1 ring-line"}`}
          >
            {confirmDelete ? "לחיצה נוספת מוחקת את המדפסת" : "מחיקת המדפסת"}
          </button>
        )}
      </div>
    </ModalFrame>
  );
}
