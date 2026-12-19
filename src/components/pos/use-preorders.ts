import { useMemo } from "react";
import { usePos } from "@/lib/pos/store";
import type { PreOrder } from "@/lib/pos/types";

const OPEN = new Set(["new", "accepted", "ready"]);
const WINDOW_MS = 18 * 60 * 60 * 1000;

export function useOpenPreOrders(): PreOrder[] {
  const preorders = usePos((state) => state.preorders);
  return useMemo(() => {
    const since = Date.now() - WINDOW_MS;
    return (preorders ?? [])
      .filter((order) => OPEN.has(order.status) && Date.parse(order.createdAt) >= since)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }, [preorders]);
}
