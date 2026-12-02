import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/** A pending order's hold (Pay started, the voucher step never finished) lasts this long. */
export const PENDING_HOLD = "15 minutes";
/** An order left at the payment provider keeps its stock this long; VNPay's own window is 15 minutes. */
export const AWAITING_PAYMENT_HOLD = "30 minutes";

/**
 * Gives back the stock of orders nobody paid (`release_stale_holds`, migration 0003): pending
 * holds older than {@link PENDING_HOLD}, and orders at the provider older than
 * {@link AWAITING_PAYMENT_HOLD}, which become `payment_failed`. Run before stock is read or taken,
 * so an abandoned checkout of the last unit doesn't sell it out for good. Best effort: a failure is
 * logged and the caller carries on with the stock as it stands.
 */
export async function releaseStaleHolds(): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("release_stale_holds", {
    p_pending_after: PENDING_HOLD,
    p_awaiting_after: AWAITING_PAYMENT_HOLD,
  });
  if (error) console.error(`release_stale_holds failed: ${error.message}`);
}
