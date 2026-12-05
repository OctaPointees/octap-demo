"use client";

import { OctapAuthError, type FinalizedVoucherUses, type OctapAuth } from "@octap/browser-sdk";

import { api, ApiError } from "@/lib/api";
import type { OrderView } from "@/lib/orders/types";
import type { UseView } from "@/lib/rewards/types";

/** How long Pay waits for the chain to mark the vouchers used. */
const CONFIRM_ATTEMPTS = 15;
const CONFIRM_INTERVAL_MS = 2000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const codeOf = (e: unknown) => (e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? null) : null);

/**
 * The first half of Pay when the order has selected vouchers: the customer's device signs one use
 * of all of them, then the store confirms them once the chain has marked them used (all or none).
 * Returns the order as it now stands; throws if they could not be used (the order keeps them
 * selected, nothing is paid).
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
      await auth.signAndFinalizeVoucherUse<FinalizedVoucherUses>(use);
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
  throw new Error("The vouchers are taking a while to confirm on-chain. Press Pay again in a moment.");
}
