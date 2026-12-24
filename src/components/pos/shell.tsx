import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { BarChart3, Boxes, ChefHat, Lightbulb, LockKeyhole, MoreHorizontal, Receipt, Settings2, ShoppingCart } from "lucide-react";
import { AppUpdateBanner } from "@/components/pos/app-update";
import { CloudSync, RegisterMark, SyncIndicator } from "@/components/pos/cloud-bar";
import { areaForPath, can } from "@/lib/pos/access";
import { HELD_OUTBOX_KEY, HISTORY_HOLD_KEY, MOVED_TO_KEY, planServerMove } from "@/lib/pos/cloud-origin";
import { canUseBusiness } from "@/lib/pos/demo";
import { BOOT_HELP_ID, BOOT_UPDATE_ID, BOOT_WATCH, WEBVIEW_STORE_URL } from "@/lib/pos/boot-watch";
import { LIITPOS_LOGO } from "@/lib/pos/kiosk";
import { clearSessionToken, isNativeApp, prepareNative, readSessionToken, readStoredCloudOrigin, writeCloudUrl } from "@/lib/pos/native";
import { CustomerMirror } from "@/components/pos/customer-mirror";
import { LockScreen } from "@/components/pos/lock-screen";
import { Overlay } from "@/components/pos/sheet";
import { usePayMode } from "@/lib/pos/pay-mode";
import { ReceiptView } from "@/components/pos/receipt";
import { ZReportView } from "@/components/pos/z-report";
import { currentUser, ensureReady, isWeekLocked, usePos } from "@/lib/pos/store";
import type { Role } from "@/lib/pos/types";

const NAV: { to: "/" | "/kitchen" | "/receipts" | "/inventory" | "/reports" | "/insights" | "/manage"; label: string; icon: typeof ShoppingCart; area: "sale" | "receipts" | "inventory" | "reports" | "manage" }[] = [
  { to: "/", label: "מכירה", icon: ShoppingCart, area: "sale" },
  { to: "/kitchen", label: "מטבח", icon: ChefHat, area: "sale" },
  { to: "/receipts", label: "קבלות", icon: Receipt, area: "receipts" },
  { to: "/inventory", label: "מלאי", icon: Boxes, area: "inventory" },
  { to: "/reports", label: "דוח", icon: BarChart3, area: "reports" },
  { to: "/insights", label: "תובנות", icon: Lightbulb, area: "manage" },
  { to: "/manage", label: "ניהול", icon: Settings2, area: "manage" },
];

function storedFlag(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

/** Point a phone that still has the old host at the new server, without touching local sales. */
function commitServerMove() {
  if (!isNativeApp()) return;
  const state = usePos.getState();
  const plan = planServerMove({
    native: true,
    savedOrigin: readStoredCloudOrigin(),
    movedTo: storedFlag(MOVED_TO_KEY),
    token: readSessionToken(),
    outbox: state.outbox,
    sales: state.stores.flatMap((store) => store.sales.map((sale) => ({ id: sale.id }))),
  });
  if (!plan.moved) return;
  try {
    if (!window.localStorage.getItem(HELD_OUTBOX_KEY)) {
      window.localStorage.setItem(HELD_OUTBOX_KEY, JSON.stringify(plan.held));
    }
    window.localStorage.setItem(HISTORY_HOLD_KEY, "1");
    window.localStorage.setItem(MOVED_TO_KEY, plan.origin);
  } catch {
    /* private mode */
  }
  writeCloudUrl(plan.origin);
  clearSessionToken();
  if (plan.clearCursor || plan.clearRegister) {
    usePos.setState({
      outbox: [],
      cloudCursor: null,
      registerNo: null,
      registerName: "",
      registerBusinessId: "",
      registerRevoked: false,
    });
  }
}

function WeekLock() {
  const lock = usePos((state) => state.lock);
  return (
    <main className="scroll-pane flex min-h-0 flex-1 flex-col bg-paper text-ink">
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center px-5">
        <img src={LIITPOS_LOGO} alt="" className="h-14 w-14" />
        <h1 className="mt-4 text-2xl font-semibold">הקופה נעולה</h1>
        <p className="mt-2 text-sm text-pretty text-muted">
          עבר שבוע בלי חיבור לענן. המכירות שנשמרו במכשיר לא נמחקו, אבל אי אפשר למכור עד שהבעלים משחרר את הנעילה והקופה מתחברת שוב לרשת.
        </p>
        <button type="button" onClick={lock} className="mt-6 h-12 rounded-2xl bg-surface text-sm ring-1 ring-line">
          חזרה לכניסה
        </button>
      </div>
    </main>
  );
}

function BootScreen() {
  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-paper px-6 text-center text-ink">
      <img src={LIITPOS_LOGO} alt="" width={64} height={64} className="h-16 w-16" />
      <h1 className="text-2xl font-semibold">Liitpos</h1>
      <p className="text-muted">טוענים את הקופה…</p>
      <p id={BOOT_HELP_ID} role="alert" className="max-w-md text-sm text-pretty" suppressHydrationWarning />
      <a id={BOOT_UPDATE_ID} href={WEBVIEW_STORE_URL} style={{ display: "none" }} className="min-h-12 items-center justify-center rounded-2xl bg-pine px-6 text-base font-semibold text-pine-ink" suppressHydrationWarning>
        עדכון רכיב התצוגה
      </a>
      <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: BOOT_WATCH }} />
    </main>
  );
}

/** Startup threw. Nothing is reset here: the saved sales stay in the device as they were. */
function BootFailed({ message }: { message: string }) {
  return (
    <main className="scroll-pane flex min-h-0 flex-1 flex-col bg-paper text-ink">
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center px-5">
        <img src={LIITPOS_LOGO} alt="" className="h-14 w-14" />
        <h1 className="mt-4 text-2xl font-semibold">הקופה לא נפתחה</h1>
        <p className="mt-2 text-sm text-pretty text-muted">
          יש תקלה בקריאת הנתונים ששמורים במכשיר. שום דבר לא נמחק. לא מסירים את האפליקציה ולא מנקים את הנתונים שלה, כי זה ימחק מכירות שעוד לא עלו לענן.
        </p>
        <p dir="ltr" className="mt-3 rounded-xl bg-key p-3 text-start text-xs break-words">{message}</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-6 h-12 rounded-2xl bg-pine text-base font-semibold text-pine-ink">
          ניסיון נוסף
        </button>
      </div>
    </main>
  );
}

function TopNav({ role }: { role: Role }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <>
      {NAV.filter((item) => can(role, item.area)).map((item) => {
        const active = pathname === item.to;
        return (
          <Link key={item.to} to={item.to} className={`top-link ${active ? "bg-pine" : ""}`} aria-current={active ? "page" : undefined}>
            {item.label}
          </Link>
        );
      })}
    </>
  );
}

/** Four screens and «עוד». Everything else, and the lock, sits in the sheet, so no label is cut off. */
function BottomNav({ role, onLock }: { role: Role; onLock: () => void }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [open, setOpen] = useState(false);
  const items = NAV.filter((item) => can(role, item.area));
  const rest = items.slice(4);
  const base = "flex min-h-13 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs";
  return (
    <>
      {items.slice(0, 4).map((item) => {
        const active = pathname === item.to;
        return (
          <Link key={item.to} to={item.to} className={`${base} ${active ? "bg-pine-soft font-semibold text-pine" : "text-muted"}`} aria-current={active ? "page" : undefined}>
            <item.icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
            <span className="nav-label">{item.label}</span>
          </Link>
        );
      })}
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`${base} ${rest.some((item) => item.to === pathname) ? "bg-pine-soft font-semibold text-pine" : "text-muted"}`}>
        <MoreHorizontal className="size-6" strokeWidth={1.75} aria-hidden="true" />
        <span className="nav-label">עוד</span>
      </button>
      {open ? (
        <Overlay title="עוד" onClose={() => setOpen(false)}>
          <div className="space-y-2">
            {rest.map((item) => (
              <Link key={item.to} to={item.to} replace onClick={() => setOpen(false)} className="flex min-h-14 items-center gap-3 rounded-2xl bg-key px-4 text-base font-semibold">
                <item.icon className="size-5" aria-hidden="true" />
                {item.label}
              </Link>
            ))}
            <button type="button" onClick={onLock} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-key px-4 text-base font-semibold">
              <LockKeyhole className="size-5" aria-hidden="true" />
              נעילה
            </button>
          </div>
        </Overlay>
      ) : null}
    </>
  );
}

export function PosFrame({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState("");
  const receiptToPrint = usePos((state) => state.receiptToPrint);
  const zToPrint = usePos((state) => state.zToPrint);
  const user = usePos(currentUser);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const lock = usePos((state) => state.lock);
  const businessName = usePos((state) => state.settings.businessName);
  const businessCode = usePos((state) => state.settings.code);
  const activeStoreId = usePos((state) => state.activeStoreId);
  const lastGoodSync = usePos((state) => state.lastGoodSync);
  const appliedReleaseAt = usePos((state) => state.appliedReleaseAt);
  const paying = usePayMode((state) => state.open);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        await usePos.persist.rehydrate();
      } catch {
        // Keep the in-memory catalog if storage is unavailable.
      }
      try {
        ensureReady();
        commitServerMove();
        if (live) setReady(true);
      } catch (error) {
        console.error(error);
        if (live) setBootError(error instanceof Error ? error.message : String(error));
      }
    })();
    prepareNative();
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  if (pathname.startsWith("/r/") || pathname.startsWith("/c/") || pathname.startsWith("/o/")) {
    return <div className="public-sheet scroll-pane bg-paper text-ink">{children}</div>;
  }

  if (!ready) {
    return (
      <div className="shell-safe">
        {bootError ? <BootFailed message={bootError} /> : <BootScreen />}
      </div>
    );
  }

  if (pathname.startsWith("/admin")) {
    return (
      <>
        <AppUpdateBanner />
        <CustomerMirror />
        <CloudSync />
        <div className="shell-safe">
          <div className="scroll-pane min-h-0 flex-1">{children}</div>
        </div>
      </>
    );
  }

  if (pathname.startsWith("/kiosk") || pathname.startsWith("/board")) {
    if (!canUseBusiness(activeStoreId, businessCode)) {
      return (
        <>
          <AppUpdateBanner />
          <CustomerMirror />
        <CloudSync />
          <div className="shell-safe">
            <LockScreen />
          </div>
        </>
      );
    }
    return (
      <>
        <AppUpdateBanner />
        <CustomerMirror />
        <CloudSync />
        <div className="shell-safe">{isWeekLocked(lastGoodSync, appliedReleaseAt, now) ? <WeekLock /> : <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>}</div>
      </>
    );
  }

  if (!user) {
    return (
      <>
        <AppUpdateBanner />
        <CustomerMirror />
        <CloudSync />
        <div className="shell-safe">
          <LockScreen />
        </div>
      </>
    );
  }

  if (isWeekLocked(lastGoodSync, appliedReleaseAt, now)) {
    return (
      <>
        <AppUpdateBanner />
        <CustomerMirror />
        <CloudSync />
        <div className="shell-safe">
          <WeekLock />
        </div>
      </>
    );
  }

  const allowed = can(user.role, areaForPath(pathname));

  return (
    <>
      <AppUpdateBanner />
      <CustomerMirror />
      <CloudSync />
      <div className="pos-frame shell-safe overflow-hidden">
        <header className="top-bar no-print">
          <span className="text-2xl font-bold">Liitpos</span>
          <nav aria-label="ראשי" inert={paying} className={`flex shrink-0 gap-0.5 ${paying ? "opacity-45" : ""}`}>
            <TopNav role={user.role} />
          </nav>
          <div id="sale-search" className="flex min-w-0 flex-1" />
          <span className="hidden max-w-40 truncate text-sm xl:block">{user.name}</span>
          <button type="button" onClick={lock} disabled={paying} aria-label="נעילה" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-deep-soft disabled:opacity-45">
            <LockKeyhole className="size-5" aria-hidden="true" />
          </button>
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {pathname === "/" || pathname === "/manage" ? null : (
            <div className="no-print flex h-9 shrink-0 items-center gap-2 px-3">
              <RegisterMark />
              <div className="ms-auto">
                <SyncIndicator />
              </div>
            </div>
          )}
          <div key={pathname} className="page-enter flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {allowed ? (
              children
            ) : (
              <main className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <h1 className="text-xl font-semibold">אין הרשאה</h1>
                <p className="text-sm text-muted">המסך הזה שמור לתפקיד אחר ב{businessName}.</p>
                <Link to="/" className="flex h-12 items-center rounded-2xl bg-pine px-5 font-semibold text-pine-ink">
                  חזרה למכירה
                </Link>
              </main>
            )}
          </div>
          {paying ? null : (
            <nav aria-label="ראשי" className="app-nav-bottom safe-bottom no-print flex shrink-0 gap-1 border-t border-line bg-surface px-2 py-1 lg:hidden">
              <BottomNav role={user.role} onLock={lock} />
            </nav>
          )}
        </div>
      </div>
      {receiptToPrint ? (
        <div className="print-root">
          <ReceiptView sale={receiptToPrint} purpose="print" />
        </div>
      ) : null}
      {zToPrint ? (
        <div className="print-root">
          <ZReportView report={zToPrint} />
        </div>
      ) : null}
    </>
  );
}

export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="shrink-0 px-3 pt-4 pb-2">
      <h1 className="text-xl font-semibold">{title}</h1>
      {subtitle ? <p className="text-sm text-muted">{subtitle}</p> : null}
    </header>
  );
}