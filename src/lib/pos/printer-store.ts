import { create } from "zustand";
import { effectivePrinters, normalizePrinters, type PrinterConfig } from "@/lib/pos/printers";
import type { Settings } from "@/lib/pos/types";

/**
 * This device's printer list. Stored on the device only, like the register
 * number: a USB cable and a network address belong to the register that uses
 * them. Null until the list is edited here; until then the older single USB
 * printer from the business settings keeps working.
 */
const KEY = "liitpos-printers-v1";

export type PrinterHealth = { at: string; ok: boolean; message: string };

type PrinterState = {
  stored: PrinterConfig[] | null;
  /** Last result per printer id, for the settings screen. Not persisted. */
  health: Record<string, PrinterHealth>;
  save: (list: PrinterConfig[]) => void;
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

export const usePrinters = create<PrinterState>((set) => ({
  stored: readStored(),
  health: {},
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
  return effectivePrinters(usePrinters.getState().stored, settings);
}
