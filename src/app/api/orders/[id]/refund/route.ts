import { OctaApiError, OctaSdkError, type ReverseTransactionResponse } from "@octap/sdk";

import { customerErrorResponse, requireMember } from "@/lib/octap/customer";
import { isDefiniteFailure, recordOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface RefundResponse {
  orderId: string;
  status: "refunded";
  /** True when the order was already refunded and nothing new happened. */
  alreadyRefunded: boolean;
  reversal: ReverseTransactionResponse | null;
}

type RefundErrorCode =
  | "not_found"
  | "not_refundable"
  | "no_earn"
  | "already_reversed"
  | "earn_not_confirmed"
  | "points_spent"
  | "conflict"
  | "outcome_unknown";

function fail(status: number, error: RefundErrorCode, message: string): Response {
  return Response.json({ error, message }, { status });
}

/** Core's reversal refusals (api/src/domain/credits/reversal.service.ts), mapped to store messages. */
function reversalRefusal(error: OctaApiError): Response | null {
  const message = error.message ?? "";
  if (error.statusCode === 400 && /already been reversed/i.test(message)) {
    return fail(409, "already_reversed", "The points for this order were already reversed.");
  }
  if (error.statusCode === 400 && /only a confirmed transaction/i.test(message)) {
    return fail(
      409,
      "earn_not_confirmed",
      "The points for this order are not confirmed yet. Try again once the points are confirmed.",
    );
  }
  if (error.statusCode === 409 && /earn cannot be reversed/i.test(message)) {
    return fail(
      409,
      "points_spent",
      "The points from this order were already spent (or are about to expire), so they cannot be taken back.",
    );
  }
  if (error.statusCode === 409) {
    return fail(409, "conflict", "Another refund of this order is in progress. Refresh and try again.");
  }
  return null;
}

/**
 * Refunds a whole paid order: reverses the points its earn added, then marks the
 * order `refunded`. The key is derived from the order (`refund-<orderId>`), so a
 * second refund replays the first reversal instead of reversing twice. An unknown
 * outcome is retried with the same key, never a new one.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/refund">) {
  try {
    const { memberId } = await requireMember(req);
    const { id: orderId } = await ctx.params;
    const db = getSupabaseAdmin();

    // Only the owning member may see the order; anyone else gets the same 404.
    const { data: order, error: orderError } = await db
      .from("orders")
      .select("id, member_id, status")
      .eq("id", orderId)
      .eq("member_id", memberId)
      .maybeSingle();
    if (orderError && orderError.code !== "22P02") throw new Error(orderError.message); // 22P02: not a uuid
    if (!order) return fail(404, "not_found", "Order not found.");

    if (order.status === "refunded") {
      const body: RefundResponse = { orderId, status: "refunded", alreadyRefunded: true, reversal: null };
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
    if (!earn?.transaction_id) {
      return fail(409, "no_earn", "This order has no earned points to reverse yet. Try again in a moment.");
    }

    const request = { transactionId: earn.transaction_id, idempotencyKey: `refund-${orderId}`, reason: "Order refunded" };
    let reversal: ReverseTransactionResponse;
    try {
      reversal = await recordOp(
        "reverse",
        request.idempotencyKey,
        request,
        () => getOctapClient().reverseTransaction(request),
        { memberId, orderId },
      );
    } catch (error) {
      if (error instanceof OctaApiError) {
        const refusal = reversalRefusal(error);
        if (refusal) return refusal;
      }
      // network, aborted, 429 and 5xx: the reversal may or may not have happened
      if (error instanceof OctaSdkError && !isDefiniteFailure(error)) {
        return fail(
          502,
          "outcome_unknown",
          "We could not confirm the refund. Try again: retrying is safe and never refunds twice.",
        );
      }
      throw error;
    }

    // Guarded: only a paid order moves to refunded, so a concurrent refund cannot flip it twice.
    const { error: updateError } = await db
      .from("orders")
      .update({ status: "refunded" })
      .eq("id", orderId)
      .eq("status", "paid");
    if (updateError) throw new Error(updateError.message);

    const body: RefundResponse = { orderId, status: "refunded", alreadyRefunded: false, reversal };
    return Response.json(body);
  } catch (error) {
    return customerErrorResponse(error);
  }
}
