import { create } from "zustand";

/** `open` locks the main navigation. `started` means money was taken or a charge is running. */
export const usePayMode = create<{ open: boolean; started: boolean }>(() => ({ open: false, started: false }));
