/**
 * `octap_ops.status` and the order it may change in. `recordOp` and the webhook route
 * both move a row only along these pairs, so a late or replayed answer never undoes
 * a newer one (a same-key earn retry answering CONFIRMED cannot overwrite a webhook's
 * REVERSED, and a claim retry answering RESERVED cannot undo AVAILABLE).
 */

/** Loyalty transaction statuses plus voucher ownership statuses. */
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

export const OP_STATUSES: readonly OctapOpStatus[] = [
  "PENDING",
  "CONFIRMED",
  "FAILED",
  "REVERSED",
  "RESERVED",
  "AVAILABLE",
  "REDEEMED",
  "EXPIRED",
  "CANCELLED",
];

/** Statuses whose outcome is still open: the call or the chain has not settled it. */
export const OPEN_STATUSES: readonly OctapOpStatus[] = ["PENDING", "RESERVED"];

/**
 * The statuses each status may move to. Anything not listed is refused.
 * - PENDING: the row recordOp writes before the call; any outcome may follow.
 * - RESERVED: a points hold or a claim waiting for the chain.
 * - CONFIRMED: only a reversal comes after it.
 * - AVAILABLE: a held voucher; it can be used, expire or be cancelled.
 * - FAILED, REVERSED, REDEEMED, EXPIRED, CANCELLED: final, with one exception for
 *   FAILED (see `CALL_RETRY_AFTER_FAILED`).
 */
export const NEXT_STATUSES: Readonly<Record<OctapOpStatus, readonly OctapOpStatus[]>> = {
  PENDING: ["RESERVED", "AVAILABLE", "CONFIRMED", "FAILED", "REVERSED", "REDEEMED", "EXPIRED", "CANCELLED"],
  RESERVED: ["AVAILABLE", "CONFIRMED", "FAILED", "REVERSED", "REDEEMED", "EXPIRED", "CANCELLED"],
  CONFIRMED: ["REVERSED"],
  AVAILABLE: ["REDEEMED", "EXPIRED", "CANCELLED"],
  FAILED: [],
  REVERSED: [],
  REDEEMED: [],
  EXPIRED: [],
  CANCELLED: [],
};

/**
 * Who reports the new status:
 * - "call": the answer to the store's own SDK call (`recordOp`).
 * - "webhook": an OctaP event, applied by the webhook route or the activity backfill.
 */
export type StatusSource = "call" | "webhook";

/**
 * Settled successes a same-key call may report over FAILED. FAILED means Core
 * definitely rejected that attempt and nothing happened (see `isDefiniteFailure`),
 * so a later success under the same key is authoritative. Example: a refund tried
 * before its earn confirmed answers 400; the same `refund-<orderId>` key succeeds
 * later. A webhook never moves FAILED.
 */
export const CALL_RETRY_AFTER_FAILED: readonly OctapOpStatus[] = ["CONFIRMED", "AVAILABLE", "REDEEMED"];

export function isOpStatus(value: unknown): value is OctapOpStatus {
  return typeof value === "string" && (OP_STATUSES as readonly string[]).includes(value);
}

/** True when a row in `from` (null: no status yet) may move to `to`. Staying put is not a move. */
export function canTransition(from: OctapOpStatus | null, to: OctapOpStatus, source: StatusSource): boolean {
  if (from === null) return true;
  if (from === "FAILED" && source === "call") return CALL_RETRY_AFTER_FAILED.includes(to);
  return NEXT_STATUSES[from].includes(to);
}

/** The statuses a row may be in for a move to `to` to be allowed. */
export function statusesThatMayBecome(to: OctapOpStatus, source: StatusSource): OctapOpStatus[] {
  return OP_STATUSES.filter((from) => canTransition(from, to, source));
}

/**
 * A PostgREST `or` filter matching the rows that may move to `to`, for a guarded update:
 * `db.from("octap_ops").update({ status: to }).eq("id", id).or(statusGuard(to, "call"))`.
 * The check runs inside the UPDATE, so two writers racing cannot move a row backwards.
 */
export function statusGuard(to: OctapOpStatus, source: StatusSource): string {
  const from = statusesThatMayBecome(to, source);
  return from.length > 0 ? `status.is.null,status.in.(${from.join(",")})` : "status.is.null";
}
