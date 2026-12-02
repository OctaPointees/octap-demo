import "server-only";

import { OctaApiError, OctaSdkError, type ReverseTransactionResponse } from "@octap/sdk";

import { isDefiniteFailure, recordOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";

/**
 * Reversing one OctaP transaction for an order: the refund route uses it for the earn and the
 * points spent at checkout, and Pay uses it to give points back when an item sold out.
 */

export type RefundErrorCode =
  | "not_found"
  | "not_refundable"
  | "no_earn"
  | "already_reversed"
  | "earn_not_confirmed"
  | "points_spent"
  | "conflict"
  | "outcome_unknown";

export function fail(status: number, error: RefundErrorCode, message: string): Response {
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

export type ReversalOutcome = { ok: true; response: ReverseTransactionResponse } | { ok: false; response: Response };

/**
 * Reverses one transaction under `key`. A retry with the same key replays the first
 * reversal, so a refund that stopped halfway is safe to run again.
 */
export async function reverseOnce(
  transactionId: string,
  key: string,
  memberId: string,
  orderId: string,
  reason = "Order refunded",
): Promise<ReversalOutcome> {
  const request = { transactionId, idempotencyKey: key, reason };
  try {
    const response = await recordOp("reverse", key, request, () => getOctapClient().reverseTransaction(request), {
      memberId,
      orderId,
    });
    return { ok: true, response };
  } catch (error) {
    if (error instanceof OctaApiError) {
      const refusal = reversalRefusal(error);
      if (refusal) return { ok: false, response: refusal };
    }
    // network, aborted, 429 and 5xx: the reversal may or may not have happened
    if (error instanceof OctaSdkError && !isDefiniteFailure(error)) {
      return {
        ok: false,
        response: fail(
          502,
          "outcome_unknown",
          "We could not confirm the refund. Try again: retrying is safe and never refunds twice.",
        ),
      };
    }
    throw error;
  }
}
