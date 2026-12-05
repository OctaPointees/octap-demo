import "server-only";

import { OctaApiError, OctaNetworkError, OctaRequestAbortedError } from "@octap/sdk";

import { isOpStatus, statusGuard, type OctapOpStatus } from "@/lib/octap/status";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export type { OctapOpStatus } from "@/lib/octap/status";

/** Every OctaP write the store makes, one value per `octap_ops.kind`. */
export type OctapOpKind =
  | "earn"
  | "redeem_reserve"
  | "redeem_finalize"
  | "reverse"
  | "voucher_claim"
  | "voucher_use"
  | "voucher_reissue"
  | "verify_customer";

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
 * - verify_customer: no status field; success means CONFIRMED
 * - claim / grant / prepare / finalize use: `voucherOwnershipId`, `status`
 *   (VoucherOwnershipStatus), and on claims an optional `transactionId`. A use of several
 *   vouchers (`vouchers: [...]`) is matched on its first voucher.
 */
export function extractMatchKeys(kind: OctapOpKind, response: unknown): MatchKeys {
  const r = (response ?? {}) as Record<string, unknown>;
  // a use of several vouchers answers `vouchers: [...]`, all used or none: the first one stands
  // for the use, so its `voucher.redeemed` moves the op
  const first = (Array.isArray(r.vouchers) && r.vouchers[0] && typeof r.vouchers[0] === "object"
    ? r.vouchers[0]
    : {}) as Record<string, unknown>;
  const transactionId = str(r.transactionId) ?? str(r.reversalTransactionId);
  const ownershipId = str(r.voucherOwnershipId) ?? str(r.ownershipId) ?? str(first.voucherOwnershipId);
  const rawStatus = str(r.status) ?? str(first.status);
  let status: OctapOpStatus | null = isOpStatus(rawStatus) ? rawStatus : null;
  if (!status && (kind === "reverse" || kind === "verify_customer")) status = "CONFIRMED";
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
 * True only when Core definitely rejected the call, so nothing happened: a 4xx
 * `OctaApiError` other than 409 and 429.
 * - 409 can mean an earlier op under this key, or a hold still resolving on-chain, is live.
 * - 429 means retry later.
 */
export function isDefiniteFailure(error: unknown): boolean {
  if (!(error instanceof OctaApiError)) return false;
  const code = error.statusCode;
  return code >= 400 && code < 500 && code !== 409 && code !== 429;
}

/**
 * Runs one OctaP write and records it in `octap_ops` (the Inspector and webhook
 * matching read from there).
 *
 * 1. Inserts a PENDING row keyed by `idempotencyKey` before the call, so a crash
 *    mid-call still leaves a trace. A retry with the same key reuses the existing
 *    row as it is: its status and error are not reset.
 * 2. Runs `call()`. Pass the same `idempotencyKey` to the SDK inside it.
 * 3. On success, saves the response and its match keys (transactionId,
 *    voucherOwnershipId). The status moves only forward, along the pairs in
 *    `@/lib/octap/status` (the webhook route follows the same pairs), so a
 *    same-key retry never undoes a newer status such as a webhook's REVERSED.
 *    The one way back from FAILED: a same-key retry that succeeds (CONFIRMED,
 *    AVAILABLE or REDEEMED), since FAILED means that earlier attempt did nothing.
 * 4. On error, only a definite rejection (a 4xx `OctaApiError`, except 409 and
 *    429; see `isDefiniteFailure`) marks an open row FAILED. Network, aborted,
 *    409, 429 and 5xx errors have an unknown or still-live outcome, so the row
 *    stays open with the error stored. Retry those with the SAME key. Callers
 *    decide when to use a new key from `error.statusCode` and the message (for
 *    example, voucher use's "prepare again" 409). The original error is then
 *    rethrown. A settled row is never touched.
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

  const { error: insertError } = await db.from("octap_ops").upsert(
    {
      kind,
      idempotency_key: idempotencyKey,
      member_id: context.memberId,
      order_id: context.orderId ?? null,
      request: request ?? {},
      status: "PENDING",
    },
    { onConflict: "idempotency_key", ignoreDuplicates: true },
  );
  if (insertError) throw new Error(`recordOp: could not write octap_ops: ${insertError.message}`);

  const { data: op, error: selectError } = await db
    .from("octap_ops")
    .select("id")
    .eq("idempotency_key", idempotencyKey)
    .single();
  if (selectError) throw new Error(`recordOp: could not read octap_ops: ${selectError.message}`);

  // rows whose outcome is still open (the ones that may become FAILED)
  const openFilter = statusGuard("FAILED", "call");

  try {
    const result = await call();
    const { status, ...keys } = extractMatchKeys(kind, result);

    const saved = await db
      .from("octap_ops")
      .update({ response: result ?? null, error: null, ...keys })
      .eq("id", op.id);
    if (saved.error) console.error(`recordOp: could not save response for op ${op.id}`, saved.error.message);

    if (status) {
      // only forward: the guard runs inside the UPDATE, so a racing webhook is never undone
      const { error } = await db.from("octap_ops").update({ status }).eq("id", op.id).or(statusGuard(status, "call"));
      if (error) console.error(`recordOp: could not save status for op ${op.id}`, error.message);
    }
    return result;
  } catch (callError) {
    const definite = isDefiniteFailure(callError);
    const { error } = await db
      .from("octap_ops")
      .update({ error: serializeOctapError(callError), ...(definite ? { status: "FAILED" as const } : {}) })
      .eq("id", op.id)
      .or(openFilter);
    if (error) console.error(`recordOp: could not save failure for op ${op.id}`, error.message);
    throw callError;
  }
}

/**
 * Records a call that already finished, for calls whose member is only known from
 * the response (such as `verifyCustomer`). Inserts once per `idempotencyKey`, so a
 * repeat with the same key changes nothing. Never put tokens or secrets in
 * `request`. A logging failure is reported but never thrown.
 */
export async function recordCompletedOp(
  kind: OctapOpKind,
  idempotencyKey: string,
  request: unknown,
  response: unknown,
  context: OctapOpContext,
): Promise<void> {
  const { status, ...keys } = extractMatchKeys(kind, response);
  const { error } = await getSupabaseAdmin()
    .from("octap_ops")
    .upsert(
      {
        kind,
        idempotency_key: idempotencyKey,
        member_id: context.memberId,
        order_id: context.orderId ?? null,
        request: request ?? {},
        response: response ?? null,
        status: status ?? "CONFIRMED",
        ...keys,
      },
      { onConflict: "idempotency_key", ignoreDuplicates: true },
    );
  if (error) console.error(`recordCompletedOp: could not write ${kind} op`, error.message);
}
