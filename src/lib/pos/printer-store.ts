import { create } from "zustand";
import { effectivePrinters, normalizePrinters, type PrinterConfig } from "@/lib/pos/printers";
import type { Settings } from "@/lib/pos/types";

/**
 * This device's own printers (USB, and network printers kept to this
 * register). Shared network printers live in the business settings and reach
 * every register through sync. Null until the list is edited here; until then
 * the older single USB printer from the business settings keeps working.
 */
const KEY = "liitpos-printers-v1";
/** Shared business printers this device does not use. */
const SKIP_KEY = "liitpos-printers-skip-v1";

export type PrinterHealth = { at: string; ok: boolean; message: string };

type PrinterState = {
  stored: PrinterConfig[] | null;
  skipped: string[];
  /** Last result per printer id, for the settings screen. Not persisted. */
  health: Record<string, PrinterHealth>;
  save: (list: PrinterConfig[]) => void;
  setSkipped: (id: string, skip: boolean) => void;
  report: (id: string, ok: boolean, message: string) => void;
};

function readStored(): PrinterConfig[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    return normalizePrinters(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function readSkipped(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SKIP_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 20) : [];
  } catch {
    return [];
  }
}

export const usePrinters = create<PrinterState>((set, get) => ({
  stored: readStored(),
  skipped: readSkipped(),
  health: {},
  setSkipped: (id, skip) => {
    const next = skip ? [...new Set([...get().skipped, id])] : get().skipped.filter((item) => item !== id);
    try {
      window.localStorage.setItem(SKIP_KEY, JSON.stringify(next));
    } catch {
      /* applies until restart */
    }
    set({ skipped: next });
  },
  save: (list) => {
    const clean = normalizePrinters(list);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(clean));
    } catch {
      /* storage full or blocked: the list still applies until restart */
    }
    set({ stored: clean });
  },
  report: (id, ok, message) => set((state) => ({ health: { ...state.health, [id]: { at: new Date().toISOString(), ok, message } } })),
}));

export function devicePrinters(settings: Partial<Settings>): PrinterConfig[] {
  const state = usePrinters.getState();
  return effectivePrinters(state.stored, settings, state.skipped);
}
