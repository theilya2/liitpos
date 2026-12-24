/**
 * Payment used to cover the whole screen. Now it sits beside the ticket, so these
 * rules keep a cashier from losing money that was already taken.
 */

/** What "back to the ticket" may do right now. */
export function leavePay({ busy, taken }: { busy: boolean; taken: number }): "stay" | "ask" | "leave" {
  if (busy) return "stay";
  return taken > 0 ? "ask" : "leave";
}

/** True when a tender was approved by a card terminal, so it must also be cancelled there. */
export function tenderWarning(tenders: { authCode?: string | null }[]): boolean {
  return tenders.some((tender) => Boolean(tender.authCode));
}

/** Products never join a ticket that is being paid. A voucher may, until something was charged. */
export function scanInPay({ paying, credit, started }: { paying: boolean; credit: boolean; started: boolean }): "allow" | "refuse" {
  if (!paying) return "allow";
  return credit && !started ? "allow" : "refuse";
}
