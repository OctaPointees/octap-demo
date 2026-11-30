import "server-only";

import { OctaApiError, OctaNetworkError, OctaRequestAbortedError } from "@octap/sdk";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/** Every OctaP write the store makes, one value per `octap_ops.kind`. */
export type OctapOpKind =
  | "earn"
  | "redeem_reserve"
  | "redeem_finalize"
  | "reverse"
  | "voucher_claim"
  | "voucher_use";

/** `octap_ops.status`: loyalty transaction statuses plus voucher ownership statuses. */
export type OctapOpStatus =
  | "PENDING"
  | "CONFIRMED"
  | "FAILED"
  | "REVERSED"
  | "RESERVED"
  | "AVAILABLE"
  | "REDEEMED"
  | "EXPIRED"
  | "CANCELLED";

export interface OctapOpContext {
  /** The OctaP memberId (organizationEndUserId) the call acts for. Required. */
  memberId: string;
  orderId?: string | null;
}

export interface OctapOpRow {
  id: string;
  order_id: string | null;
  member_id: string;
  kind: OctapOpKind;
  idempotency_key: string;
  transaction_id: string | null;
  voucher_ownership_id: string | null;
  status: OctapOpStatus | null;
  request: unknown;
  response: unknown;
  error: unknown;
  created_at: string;
  updated_at: string;
}

const OP_STATUSES = new Set<string>([
  "PENDING",
  "CONFIRMED",
  "FAILED",
  "REVERSED",
  "RESERVED",
  "AVAILABLE",
  "REDEEMED",
  "EXPIRED",
  "CANCELLED",
]);

interface MatchKeys {
  transaction_id: string | null;
  voucher_ownership_id: string | null;
  status: OctapOpStatus | null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Pulls the keys webhooks match on out of an SDK response (@octap/contracts 0.2.1):
 * - earn / reserve / finalize: `transactionId`, `status` (LoyaltyTxStatus)
 * - reverse: `reversalTransactionId` (no status field; success means CONFIRMED)
 * - claim / grant / prepare / finalize use: `voucherOwnershipId`, `status`
 *   (VoucherOwnershipStatus), and on claims an optional `transactionId`
 */
export function extractMatchKeys(kind: OctapOpKind, response: unknown): MatchKeys {
  const r = (response ?? {}) as Record<string, unknown>;
  const transactionId = str(r.transactionId) ?? str(r.reversalTransactionId);
  const ownershipId = str(r.voucherOwnershipId) ?? str(r.ownershipId);
  const rawStatus = str(r.status);
  let status: OctapOpStatus | null = rawStatus && OP_STATUSES.has(rawStatus) ? (rawStatus as OctapOpStatus) : null;
  if (!status && kind === "reverse") status = "CONFIRMED";
  return { transaction_id: transactionId, voucher_ownership_id: ownershipId, status };
}

/** A JSON-safe description of an SDK error, stored in `octap_ops.error`. */
export function serializeOctapError(error: unknown): Record<string, unknown> {
  if (error instanceof OctaApiError) {
    return {
      type: "api",
      statusCode: error.statusCode,
      statusText: error.statusText,
      message: error.message,
      body: error.responseBody ?? null,
    };
  }
  if (error instanceof OctaNetworkError) return { type: "network", message: error.message };
  if (error instanceof OctaRequestAbortedError) return { type: "aborted", message: error.message };
  if (error instanceof Error) return { type: "unknown", name: error.name, message: error.message };
  return { type: "unknown", message: String(error) };
}

/**
 * Runs one OctaP write and records it in `octap_ops` (the Inspector and webhook
 * matching read from there).
 *
 * 1. Upserts a PENDING row keyed by `idempotencyKey` before the call, so a crash
 *    mid-call still leaves a trace. A retry with the same key reuses the row.
 * 2. Runs `call()`. Pass the same `idempotencyKey` to the SDK inside it.
 * 3. Saves the response plus its match keys (transactionId, voucherOwnershipId,
 *    status), or on failure status FAILED plus the serialized error, then
 *    returns the result or rethrows the original error.
 *
 * @example
 *   const earned = await recordOp("earn", key, req, () => client.earnPoints(req), { memberId, orderId });
 */
export async function recordOp<T>(
  kind: OctapOpKind,
  idempotencyKey: string,
  request: unknown,
  call: () => Promise<T>,
  context: OctapOpContext,
): Promise<T> {
  const db = getSupabaseAdmin();

  const { data: op, error: insertError } = await db
    .from("octap_ops")
    .upsert(
      {
        kind,
        idempotency_key: idempotencyKey,
        member_id: context.memberId,
        order_id: context.orderId ?? null,
        request: request ?? {},
        status: "PENDING",
        error: null,
      },
      { onConflict: "idempotency_key" },
    )
    .select("id")
    .single();
  if (insertError) throw new Error(`recordOp: could not write octap_ops: ${insertError.message}`);

  try {
    const result = await call();
    const { status, ...keys } = extractMatchKeys(kind, result);
    const { error } = await db
      .from("octap_ops")
      // a response without a known status keeps the row PENDING
      .update({ response: result ?? null, error: null, ...keys, ...(status ? { status } : {}) })
      .eq("id", op.id);
    if (error) console.error(`recordOp: could not save response for op ${op.id}`, error.message);
    return result;
  } catch (callError) {
    const { error } = await db
      .from("octap_ops")
      .update({ status: "FAILED", error: serializeOctapError(callError) })
      .eq("id", op.id);
    if (error) console.error(`recordOp: could not save failure for op ${op.id}`, error.message);
    throw callError;
  }
}
