"use client";

import { OctapAuthError, type OctapAuth } from "@octap/browser-sdk";

import { api, ApiError } from "@/lib/api";
import type { OrderView } from "@/lib/orders/types";
import type { UseView } from "@/lib/rewards/types";

/** How long Pay waits for the chain to mark the voucher used. */
const CONFIRM_ATTEMPTS = 15;
const CONFIRM_INTERVAL_MS = 2000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const codeOf = (e: unknown) => (e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? null) : null);

/**
 * The first half of Pay when the order has a selected voucher: the customer's device signs its
 * use, then the store confirms it once the chain has marked it used. Returns the order as it now
 * stands; throws if the voucher could not be used (the order keeps it selected, nothing is paid).
 */
export async function spendOrderVoucher(
  auth: OctapAuth,
  orderId: string,
  onStep: (step: "signing" | "confirming") => void,
): Promise<OrderView> {
  onStep("signing");
  const { use } = await api.post<{ use: UseView | null }>(`/api/orders/${orderId}/voucher/prepare`);
  if (use) {
    try {
      await auth.signAndFinalizeVoucherUse(use);
    } catch (e) {
      // the use may have gone through anyway: the store checks the chain before confirming
      if (!(e instanceof OctapAuthError && e.code === "outcome-unknown")) throw e;
    }
  }

  onStep("confirming");
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
    try {
      return await api.post<OrderView>(`/api/orders/${orderId}/voucher/confirm`);
    } catch (e) {
      if (codeOf(e) !== "confirming") throw e;
      await wait(CONFIRM_INTERVAL_MS);
    }
  }
  throw new Error("The voucher is taking a while to confirm on-chain. Press Pay again in a moment.");
}
