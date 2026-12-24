import { useEffect, useRef } from "react";

/** Open dialogs, newest last. Only the top one answers Back, Escape and Tab. */
const stack: symbol[] = [];
/** Close handlers of the open dialogs. */
const closers = new Map<symbol, () => void>();
/** Pops we caused ourselves when the last dialog closed another way. */
let ownPops = 0;
let listening = false;
/** Tag of the one history entry we add while any dialog is open. */
let guardTag: string | null = null;
let pending = false;

const MARK = "liitposDialog";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function onGuard(): boolean {
  const state = window.history.state as Record<string, unknown> | null;
  return Boolean(guardTag && state && state[MARK] === guardTag);
}

/**
 * Keep exactly one extra history entry while any dialog is open, so the Android
 * Back button closes the top dialog instead of leaving the screen. Runs after the
 * current render settles, so a dialog that remounts or hands over to the next one
 * does not push and pop in a race.
 */
function reconcile() {
  pending = false;
  const open = stack.length > 0;
  if (open && !onGuard()) {
    guardTag = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      window.history.pushState({ ...((window.history.state as object | null) ?? {}), [MARK]: guardTag }, "");
    } catch {
      guardTag = null;
    }
  } else if (!open && onGuard()) {
    guardTag = null;
    ownPops += 1;
    window.history.back();
  }
}

function schedule() {
  if (pending || typeof window === "undefined") return;
  pending = true;
  window.setTimeout(reconcile, 0);
}

function onPopState() {
  if (ownPops > 0) {
    ownPops -= 1;
    return;
  }
  // The user pressed Back: our entry is gone. Close the top dialog; if others
  // stay open, reconcile adds the entry again.
  if (!guardTag) return;
  guardTag = null;
  const top = stack[stack.length - 1];
  if (top) closers.get(top)?.();
  schedule();
}

/**
 * The Android app asks this before anything else on Back. The web view skips
 * history entries added without a touch, so history alone is not enough there.
 */
function closeTop(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  closers.get(top)?.();
  return true;
}

function listen() {
  if (listening || typeof window === "undefined") return;
  (window as Window & { liitposBack?: () => boolean }).liitposBack = closeTop;
  window.addEventListener("popstate", onPopState);
  listening = true;
}

/**
 * Shared behaviour for every sheet and dialog in the register and back office.
 * Touch first: the Android Back button (and browser Back) closes the top dialog
 * instead of leaving the screen. With a keyboard, Escape closes it too, Tab stays
 * inside, and focus returns to the button that opened it.
 * Attach the returned ref to the element that carries role="dialog".
 */
export function useDialog<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const id = Symbol("dialog");
    stack.push(id);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = ref.current;
    if (node) {
      const first = node.querySelector<HTMLElement>("[data-autofocus]") ?? node.querySelector<HTMLElement>(FOCUSABLE);
      if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "-1");
      (first ?? node).focus({ preventScroll: true });
    }

    listen();
    closers.set(id, () => closeRef.current());
    schedule();

    function onKey(event: KeyboardEvent) {
      const current = ref.current;
      if (!current || stack[stack.length - 1] !== id) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => item.offsetParent !== null);
      if (!items.length) {
        event.preventDefault();
        current.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const index = stack.indexOf(id);
      if (index >= 0) stack.splice(index, 1);
      closers.delete(id);
      schedule();
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return ref;
}
