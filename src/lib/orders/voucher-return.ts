import "server-only";

import { OctaApiError, OctaSdkError } from "@octap/sdk";

import { isDefiniteFailure, recordOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { fail } from "@/lib/orders/reversal";
import { voucherReissueKey } from "@/lib/rewards/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Giving a refunded order's vouchers back (OCT-263). A used voucher stays used, so OctaP reissues
 * it: the customer gets a new voucher of the same kind, with no points and no stock, once per used
 * voucher. The refund route runs this after the points are reversed and before it marks the order
 * refunded.
 *
 * - A voucher OctaP refuses to reissue (its catalog expires within a day, it was used another way,
 *   its points were refunded) is recorded `not_returned` with OctaP's reason, and the refund goes on.
 * - An unknown outcome (network, 5xx, 429, a 409 still in flight) stops the refund. Pressing Refund
 *   again retries under the same key, so a voucher is never reissued twice.
 * - A voucher already handled (`return_state` set) is skipped, so a retried refund only does
 *   what is left.
 */

interface UsedVoucher {
  ownership_id: string;
  title: string;
}

/** Core's 409s that settle the voucher for good (rewards.service.ts, OCT-263). */
const ALREADY_REISSUED = /already reissued as\s+(\S+)/i;
const NEVER_REISSUED = /cannot be reissued|only a used voucher can be reissued/i;

type ReissueOutcome =
  | { state: "returned"; ownershipId: string | null; note: string | null }
  | { state: "not_returned"; note: string }
  | { state: "unknown" };

async function reissue(orderId: string, memberId: string, voucher: UsedVoucher): Promise<ReissueOutcome> {
  const idempotencyKey = await voucherReissueKey(memberId, voucher.ownership_id);
  // OctaP keeps the reason with the new voucher: the order, no personal data
  const reason = `Order ${orderId} refunded`;
  const request = { voucherOwnershipId: voucher.ownership_id, idempotencyKey, reason };
  try {
    const response = await recordOp(
      "voucher_reissue",
      idempotencyKey,
      request,
      () => getOctapClient().reissueVoucher(voucher.ownership_id, { idempotencyKey, reason }),
      { memberId, orderId },
    );
    return { state: "returned", ownershipId: response.voucherOwnershipId, note: null };
  } catch (error) {
    if (error instanceof OctaApiError) {
      const message = error.message ?? "";
      // the store's key can't reissue (scope, revoked): a setup problem, not this voucher's
      if (error.statusCode === 401 || error.statusCode === 403) throw error;
      if (error.statusCode === 409) {
        const earlier = ALREADY_REISSUED.exec(message);
        // an earlier attempt already gave it back: the customer has it
        if (earlier) return { state: "returned", ownershipId: null, note: `Already returned as ${earlier[1]}.` };
        if (NEVER_REISSUED.test(message)) return { state: "not_returned", note: message };
        // another call on this voucher is still in flight: try again later
        return { state: "unknown" };
      }
      if (isDefiniteFailure(error)) return { state: "not_returned", note: message || "OctaP refused to return it." };
    }
    if (error instanceof OctaSdkError) return { state: "unknown" };
    throw error;
  }
}

/**
 * Gives back each used voucher of the order not handled yet. Resolves to `null` when every voucher
 * is settled (returned or not), or to the response that stops the refund when an outcome is unknown.
 */
export async function returnOrderVouchers(orderId: string, memberId: string): Promise<Response | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("order_vouchers")
    .select("ownership_id, title")
    .eq("order_id", orderId)
    .eq("state", "used")
    .is("return_state", null)
    .order("position", { ascending: true });
  if (error) throw new Error(`Could not read the vouchers of order ${orderId}: ${error.message}`);

  for (const voucher of (data ?? []) as UsedVoucher[]) {
    const outcome = await reissue(orderId, memberId, voucher);
    if (outcome.state === "unknown") {
      return fail(
        502,
        "outcome_unknown",
        `We could not confirm that “${voucher.title}” was given back. Try again: retrying is safe and never returns it twice.`,
      );
    }
    const { error: updateError } = await db
      .from("order_vouchers")
      .update({
        return_state: outcome.state,
        returned_ownership_id: outcome.state === "returned" ? outcome.ownershipId : null,
        return_note: outcome.note,
      })
      .eq("order_id", orderId)
      .eq("ownership_id", voucher.ownership_id)
      .is("return_state", null);
    if (updateError) throw new Error(`Could not record the return of a voucher on order ${orderId}: ${updateError.message}`);
  }
  return null;
}
