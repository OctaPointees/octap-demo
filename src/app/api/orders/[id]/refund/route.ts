import type { ReverseTransactionResponse } from "@octap/sdk";

import { customerErrorResponse, requireMember } from "@/lib/octap/customer";
import { fail, reverseOnce } from "@/lib/orders/reversal";
import { releaseOrderStock } from "@/lib/orders/service";
import { returnOrderVouchers } from "@/lib/orders/voucher-return";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface RefundResponse {
  orderId: string;
  status: "refunded";
  /** True when the order was already refunded and nothing new happened. */
  alreadyRefunded: boolean;
  /** The earn's reversal; null when the order had no earn (paid fully with points). */
  reversal: ReverseTransactionResponse | null;
  /** The reversal that gave back the points spent at checkout, if any were. */
  redemptionReversal: ReverseTransactionResponse | null;
  /** The order's used vouchers: how many were given back as new ones, and how many OctaP refused. */
  vouchers: { returned: number; notReturned: number };
}

async function voucherCounts(orderId: string): Promise<RefundResponse["vouchers"]> {
  const { data, error } = await getSupabaseAdmin()
    .from("order_vouchers")
    .select("return_state")
    .eq("order_id", orderId)
    .eq("state", "used");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { return_state: string | null }[];
  return {
    returned: rows.filter((r) => r.return_state === "returned").length,
    notReturned: rows.filter((r) => r.return_state === "not_returned").length,
  };
}

/**
 * Refunds a whole paid order, then marks it `refunded`:
 * 1. Reverses the points its earn added, under `refund-<orderId>`. A refusal or an
 *    unknown outcome stops here, so the customer never gets spent points back while
 *    keeping earned points they can no longer return.
 * 2. Then gives back the points the customer spent on it at checkout (OCT-389), under
 *    `refund-redeem-<orderId>`. An order paid fully with points has no earn and goes
 *    straight to this step.
 * 3. Then gives back the vouchers used on it, each reissued as a new voucher of the same kind
 *    (OCT-263, `@/lib/orders/voucher-return`). One OctaP refuses is recorded as not returned and
 *    the refund goes on; an unknown outcome stops here.
 * Every key comes from the order or the voucher, so a second refund replays the first calls
 * instead of repeating them. An unknown outcome is retried with the same key, never a new one.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/refund">) {
  try {
    const { memberId } = await requireMember(req);
    const { id: orderId } = await ctx.params;
    const db = getSupabaseAdmin();

    // Only the owning member may see the order; anyone else gets the same 404.
    const { data: order, error: orderError } = await db
      .from("orders")
      .select("id, member_id, status, total_paid_minor")
      .eq("id", orderId)
      .eq("member_id", memberId)
      .maybeSingle();
    if (orderError && orderError.code !== "22P02") throw new Error(orderError.message); // 22P02: not a uuid
    if (!order) return fail(404, "not_found", "Order not found.");

    if (order.status === "refunded") {
      // A refund that stopped after marking the order gives the stock back now; otherwise a no-op.
      await releaseOrderStock(orderId);
      const body: RefundResponse = {
        orderId,
        status: "refunded",
        alreadyRefunded: true,
        reversal: null,
        redemptionReversal: null,
        vouchers: await voucherCounts(orderId),
      };
      return Response.json(body);
    }
    if (order.status !== "paid") return fail(409, "not_refundable", "Only a paid order can be refunded.");

    // The order's earn: the newest one Core gave a transaction for.
    const { data: earn, error: earnError } = await db
      .from("octap_ops")
      .select("transaction_id, status")
      .eq("kind", "earn")
      .eq("order_id", orderId)
      .eq("member_id", memberId)
      .not("transaction_id", "is", null)
      .neq("status", "FAILED")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (earnError) throw new Error(earnError.message);

    // The points spent at checkout: the reservation whose spend was confirmed.
    const { data: redemption, error: redemptionError } = await db
      .from("octap_ops")
      .select("transaction_id")
      .eq("kind", "redeem_reserve")
      .eq("order_id", orderId)
      .eq("member_id", memberId)
      .eq("status", "CONFIRMED")
      .not("transaction_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (redemptionError) throw new Error(redemptionError.message);

    // Something was paid in money, so there is an earn to take back first.
    const needsEarn = Number(order.total_paid_minor) > 0;
    if ((needsEarn && !earn?.transaction_id) || (!earn?.transaction_id && !redemption?.transaction_id)) {
      return fail(409, "no_earn", "This order has no earned points to reverse yet. Try again in a moment.");
    }

    let reversal: ReverseTransactionResponse | null = null;
    if (earn?.transaction_id) {
      const outcome = await reverseOnce(earn.transaction_id, `refund-${orderId}`, memberId, orderId);
      if (!outcome.ok) return outcome.response;
      reversal = outcome.response;
    }

    let redemptionReversal: ReverseTransactionResponse | null = null;
    if (redemption?.transaction_id) {
      const outcome = await reverseOnce(redemption.transaction_id, `refund-redeem-${orderId}`, memberId, orderId);
      if (!outcome.ok) return outcome.response;
      redemptionReversal = outcome.response;
    }

    // the vouchers last: an order whose points can't be taken back keeps them used
    const stopped = await returnOrderVouchers(orderId, memberId);
    if (stopped) return stopped;

    // Guarded: only a paid order moves to refunded, so a concurrent refund cannot flip it twice.
    const { error: updateError } = await db
      .from("orders")
      .update({ status: "refunded" })
      .eq("id", orderId)
      .eq("status", "paid");
    if (updateError) throw new Error(updateError.message);
    // The goods come back: their stock returns (once, however often the refund is retried).
    await releaseOrderStock(orderId);

    const body: RefundResponse = {
      orderId,
      status: "refunded",
      alreadyRefunded: false,
      reversal,
      redemptionReversal,
      vouchers: await voucherCounts(orderId),
    };
    return Response.json(body);
  } catch (error) {
    return customerErrorResponse(error);
  }
}
