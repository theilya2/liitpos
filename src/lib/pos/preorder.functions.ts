import { createServerFn } from "@tanstack/react-start";
import {
  isOrderToken,
  isPreOrderId,
  type PreOrderRequest,
  type PublicMenu,
} from "@/lib/pos/preorder";
import type { PreOrderView } from "@/lib/pos/preorder.server";

export const getOrderMenu = createServerFn({ method: "GET" })
  .validator((token: unknown) => (typeof token === "string" ? token.slice(0, 80) : ""))
  .handler(async ({ data }): Promise<{ menu: PublicMenu | null }> => {
    if (!isOrderToken(data)) return { menu: null };
    try {
      const { loadOrderMenu } = await import("./preorder.server");
      return { menu: await loadOrderMenu(data) };
    } catch (error) {
      console.error("[order-menu]", error instanceof Error ? error.name : "failed");
      return { menu: null };
    }
  });

export const placePreOrder = createServerFn({ method: "POST" })
  .validator((input: unknown): { token: string; request: PreOrderRequest } => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      token?: unknown;
      request?: unknown;
    };
    const request = (
      raw.request && typeof raw.request === "object" ? raw.request : {}
    ) as PreOrderRequest;
    return { token: typeof raw.token === "string" ? raw.token.slice(0, 80) : "", request };
  })
  .handler(
    async ({
      data,
    }): Promise<{ ok: true; id: string; number: number } | { ok: false; error: string }> => {
      if (!isOrderToken(data.token)) return { ok: false, error: "הקישור לא תקין." };
      try {
        const { createPreOrder } = await import("./preorder.server");
        return await createPreOrder(data.token, data.request);
      } catch (error) {
        console.error("[preorder]", error instanceof Error ? error.name : "failed");
        return { ok: false, error: "לא הצלחנו לשלוח את ההזמנה. נסו שוב." };
      }
    },
  );

export const getPreOrderStatus = createServerFn({ method: "GET" })
  .validator((input: unknown): { token: string; id: string } => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      token?: unknown;
      id?: unknown;
    };
    return {
      token: typeof raw.token === "string" ? raw.token.slice(0, 80) : "",
      id: typeof raw.id === "string" ? raw.id.slice(0, 60) : "",
    };
  })
  .handler(async ({ data }): Promise<{ order: PreOrderView | null }> => {
    if (!isOrderToken(data.token) || !isPreOrderId(data.id)) return { order: null };
    try {
      const { readPreOrder } = await import("./preorder.server");
      return { order: await readPreOrder(data.token, data.id) };
    } catch (error) {
      console.error("[preorder-status]", error instanceof Error ? error.name : "failed");
      return { order: null };
    }
  });
