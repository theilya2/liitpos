import { SettingSwitch } from "@/components/pos/setting-switch";
import { ModalFrame } from "@/components/pos/modal-frame";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { ClubPanel } from "@/components/pos/club-panel";
import { PageSection, SectionNav } from "@/components/pos/section-nav";
import { OrderingAdmin } from "@/components/pos/ordering-admin";
import { KioskAdmin } from "@/components/pos/kiosk-admin";
import { PromoAdmin } from "@/components/pos/promo-admin";
import { ShelfAdmin } from "@/components/pos/shelf-admin";
import { SyncIndicator } from "@/components/pos/cloud-bar";
import { PageHeader } from "@/components/pos/shell";
import { usePos } from "@/lib/pos/store";
import { ROLE_LABEL, type Role, type StaffUser } from "@/lib/pos/types";

const ROLES: Role[] = ["cashier", "shift", "manager"];

export function ManagePage() {
  const stores = usePos((state) => state.stores);
  const activeStoreId = usePos((state) => state.activeStoreId);
  const staff = usePos((state) => state.staff);
  const switchStore = usePos((state) => state.switchStore);
  const addStore = usePos((state) => state.addStore);
  const saveStaff = usePos((state) => state.saveStaff);
  const updateSettings = usePos((state) => state.updateSettings);
  const kitchenAll = usePos((state) => state.settings.kitchenAll === true);
  const [storeName, setStoreName] = useState("");
  const [storeAddress, setStoreAddress] = useState("");
  const [storeTax, setStoreTax] = useState("");
  const [draft, setDraft] = useState<StaffUser | null>(null);
  const [staffError, setStaffError] = useState("");

  const [storeFormOpen, setStoreFormOpen] = useState(false);

  return (
    <div className="scroll-pane page-sheet min-h-0 flex-1">
      <div className="flex items-start justify-between gap-3 pe-3">
        <PageHeader title="ניהול" subtitle="חנויות, צוות, מוצרים, מבצעים, לקוחות ומסכים. המסך הזה למנהל." />
        <div className="shrink-0 pt-4 whitespace-nowrap">
          <SyncIndicator />
        </div>
      </div>
      <SectionNav label="אזורי הניהול" sections={MANAGE_SECTIONS} />
      <div className="space-y-3 px-3 pt-3 pb-8">
        <Link to="/settings" className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-2 ring-1 ring-line">
          <span>
            <span className="block font-semibold">הגדרות העסק והקופה</span>
            <span className="block text-sm text-muted">פרטים לקבלה, הדפסה, מע״מ, מסופי אשראי וקיוסק</span>
          </span>
          <ChevronLeft className="size-5 shrink-0 text-muted" aria-hidden="true" />
        </Link>

        <PageSection
          id="mg-stores"
          title="חנויות"
          action={
            <button type="button" aria-expanded={storeFormOpen} onClick={() => setStoreFormOpen((open) => !open)} className="h-12 shrink-0 rounded-xl bg-paper px-3 text-sm font-medium ring-1 ring-line">
              {storeFormOpen ? "ביטול" : "חנות חדשה"}
            </button>
          }
        >
          <ul className="space-y-2">
            {stores.map((store) => (
              <li key={store.id} className="rounded-2xl bg-paper p-3 ring-1 ring-line">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{store.settings.businessName}</p>
                    <p className="text-sm text-muted">{store.settings.address}</p>
                    <p className="text-sm text-muted">
                      מזהה <span className="tabular-nums" dir="ltr">{store.settings.code}</span> · {store.products.length} מוצרים · {store.sales.length} קבלות
                    </p>
                  </div>
                  {store.id === activeStoreId ? (
                    <span className="rounded-full bg-pine-soft px-3 py-1 text-sm font-medium text-pine">החנות הפעילה</span>
                  ) : (
                    <button type="button" onClick={() => switchStore(store.id)} className="h-12 shrink-0 rounded-xl bg-surface px-3 text-sm font-semibold text-pine ring-1 ring-pine">
                      מעבר לחנות
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {storeFormOpen ? (
            <form
              className="space-y-2 rounded-2xl bg-paper p-3 ring-1 ring-line"
              onSubmit={(event) => {
                event.preventDefault();
                if (!storeName.trim()) return;
                addStore({
                  businessName: storeName.trim(),
                  ownerName: "",
                  taxId: storeTax.trim(),
                  address: storeAddress.trim(),
                  phone: "",
                  receiptFooter: "תודה שקניתם אצלנו.",
                  vatRate: 18,
                  openingFloat: 0,
                  code: "",
                });
                setStoreName("");
                setStoreAddress("");
                setStoreTax("");
                setStoreFormOpen(false);
              }}
            >
              <h3 className="text-base font-semibold">חנות חדשה</h3>
              <LabeledInput label="שם החנות" value={storeName} onChange={setStoreName} autoFocus />
              <LabeledInput label="כתובת" value={storeAddress} onChange={setStoreAddress} />
              <LabeledInput label="עוסק מורשה" value={storeTax} onChange={setStoreTax} ltr />
              <button type="submit" disabled={!storeName.trim()} className="h-12 w-full rounded-2xl bg-pine font-semibold text-pine-ink disabled:opacity-40">
                הוספת החנות
              </button>
            </form>
          ) : null}
        </PageSection>

        <PageSection
          id="mg-staff"
          title="צוות"
          description="הקודים עובדים גם בלי רשת. כשיש חיבור הם עולים לענן."
          action={
            <button
              type="button"
              onClick={() => {
                setStaffError("");
                setDraft({ id: `u_${crypto.randomUUID()}`, name: "", pin: "", role: "cashier", active: true, storeIds: [activeStoreId] });
              }}
              className="h-12 shrink-0 rounded-xl bg-paper px-3 text-sm font-medium ring-1 ring-line"
            >
              משתמש חדש
            </button>
          }
        >
          <ul className="space-y-2">
            {staff.map((user) => (
              <li key={user.id}>
                <button
                  type="button"
                  onClick={() => {
                    setStaffError("");
                    setDraft(user);
                  }}
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-paper px-3 py-2 text-start ring-1 ring-line"
                >
                  <span>
                    <span className="block font-medium">{user.name}</span>
                    <span className="text-sm text-muted">{ROLE_LABEL[user.role]}</span>
                  </span>
                  <span className="flex items-center gap-2 text-sm">
                    {user.active ? null : <span className="rounded-full bg-copper-soft px-2 py-0.5 text-xs font-semibold text-[#9d174d]">מושבת</span>}
                    <span className="text-pine">עריכה</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </PageSection>

        <PageSection id="mg-products" title="מוצרים ומדף" description="המוצרים, המחירים והמלאי, והסדר שבו הם מופיעים במסך המכירה.">
          <div className="grid grid-cols-2 gap-2">
            <Link to="/products" className="flex h-14 items-center justify-center rounded-2xl bg-paper font-medium ring-1 ring-line">
              מוצרים ומחירים
            </Link>
            <Link to="/inventory" className="flex h-14 items-center justify-center rounded-2xl bg-paper font-medium ring-1 ring-line">
              מלאי
            </Link>
          </div>
          <ShelfAdmin />
        </PageSection>

        <div id="mg-promos" className="page-section">
          <PromoAdmin />
        </div>

        <div id="mg-club" className="page-section">
          <ClubPanel />
        </div>

        <PageSection id="mg-screens" title="מטבח וקיוסק" description="מסכים נוספים שמחוברים לקופה, ומה מופיע בהם.">
          <div className="grid grid-cols-2 gap-2">
            <Link to="/kiosk" className="col-span-2 flex h-14 items-center justify-center rounded-2xl bg-pine font-semibold text-pine-ink">
              פתיחת קיוסק ללקוחות
            </Link>
            <Link to="/kitchen" className="flex h-14 items-center justify-center rounded-2xl bg-paper font-medium ring-1 ring-line">
              מסך מטבח
            </Link>
            <Link to="/board" className="flex h-14 items-center justify-center rounded-2xl bg-paper font-medium ring-1 ring-line">
              לוח הזמנות ללקוחות
            </Link>
          </div>
          <SettingSwitch
            label="לשלוח למטבח גם הזמנות מהקופה"
            hint="כשכבוי, רק הזמנות מהקיוסק מגיעות למטבח. מתאים לבית קפה שמכין גם הזמנות דלפק."
            checked={kitchenAll}
            onChange={(next) => updateSettings({ kitchenAll: next })}
          />
          <KioskAdmin />
        </PageSection>

        <div id="mg-ordering" className="page-section">
          <OrderingAdmin />
        </div>
      </div>
      {draft ? (
        <ModalFrame
          onClose={() => setDraft(null)}
          label="משתמש"
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-surface p-4 sm:rounded-3xl"
            onSubmit={(event) => {
              event.preventDefault();
              const error = saveStaff({ ...draft, storeIds: draft.role === "manager" ? [] : draft.storeIds });
              if (error) {
                setStaffError(error);
                return;
              }
              setDraft(null);
            }}
          >
            <h2 className="min-h-12 pe-14 text-lg font-semibold leading-[3rem]">{staff.some((user) => user.id === draft.id) ? `עריכת ${draft.name || "משתמש"}` : "משתמש חדש"}</h2>
            <label className="mt-3 block">
              <span className="mb-1 block text-sm text-muted">שם</span>
              <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line" />
            </label>
            <label className="mt-3 block">
              <span className="mb-1 block text-sm text-muted">קוד 4 ספרות</span>
              <input value={draft.pin} onChange={(event) => setDraft({ ...draft, pin: event.target.value.replace(/\D/g, "").slice(0, 4) })} dir="ltr" inputMode="numeric" className="h-12 w-full rounded-xl bg-paper px-3 ring-1 ring-line tabular-nums" />
            </label>
            <p className="mt-3 text-sm text-muted">תפקיד</p>
            <div className="mt-1 grid grid-cols-3 gap-2" role="group" aria-label="תפקיד">
              {ROLES.map((role) => (
                <button key={role} type="button" aria-pressed={draft.role === role} onClick={() => setDraft({ ...draft, role })} className={`h-12 rounded-xl text-sm ${draft.role === role ? "bg-pine text-pine-ink" : "bg-paper ring-1 ring-line"}`}>
                  {ROLE_LABEL[role]}
                </button>
              ))}
            </div>
            <p className="mt-3 text-sm text-muted">{draft.role === "manager" ? "מנהל נכנס לכל החנויות." : "חנויות שהמשתמש נכנס אליהן"}</p>
            <div className="mt-2 space-y-2">
              {stores.map((store) => {
                const checked = draft.role === "manager" || draft.storeIds.includes(store.id);
                return (
                  <button
                    key={store.id}
                    type="button"
                    disabled={draft.role === "manager"}
                    onClick={() => {
                      const storeIds = draft.storeIds.includes(store.id)
                        ? draft.storeIds.filter((id) => id !== store.id)
                        : [...draft.storeIds, store.id];
                      setDraft({ ...draft, storeIds });
                    }}
                    role="checkbox"
                    aria-checked={checked}
                    className={`flex h-12 w-full items-center justify-between rounded-xl px-3 text-sm disabled:opacity-70 ${checked ? "bg-pine-soft text-pine" : "bg-paper ring-1 ring-line"}`}
                  >
                    {store.settings.businessName}
                    <span className={`flex size-6 items-center justify-center rounded-md ${checked ? "bg-pine text-pine-ink" : "bg-surface ring-1 ring-line"}`} aria-hidden="true">
                      {checked ? "✓" : ""}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3">
              <SettingSwitch label="המשתמש יכול להיכנס לקופה" checked={draft.active} onChange={(active) => setDraft({ ...draft, active })} />
            </div>
            {staffError ? <p className="mt-2 text-sm text-copper">{staffError}</p> : null}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setDraft(null)} className="h-12 rounded-2xl bg-paper">
                ביטול
              </button>
              <button type="submit" className="h-12 rounded-2xl bg-pine font-semibold text-pine-ink">
                שמירה
              </button>
            </div>
        </ModalFrame>
      ) : null}
    </div>
  );
}

const MANAGE_SECTIONS = [
  { id: "mg-stores", label: "חנויות" },
  { id: "mg-staff", label: "צוות" },
  { id: "mg-products", label: "מוצרים ומדף" },
  { id: "mg-promos", label: "מבצעים" },
  { id: "mg-club", label: "חברי מועדון" },
  { id: "mg-screens", label: "מטבח וקיוסק" },
  { id: "mg-ordering", label: "הזמנה מהנייד" },
];

function LabeledInput({ label, value, onChange, ltr, autoFocus }: { label: string; value: string; onChange: (value: string) => void; ltr?: boolean; autoFocus?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        dir={ltr ? "ltr" : undefined}
        autoFocus={autoFocus}
        className="h-12 w-full rounded-xl bg-surface px-3 ring-1 ring-line"
      />
    </label>
  );
}
