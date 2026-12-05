import "server-only";

import {
  OctaApiError,
  type FinalizePosRedemptionResponse,
  type ReservePosRedemptionRequest,
  type ReservePosRedemptionResponse,
} from "@octap/sdk";

import { getOctapServerEnv, NotConfiguredError } from "@/lib/env";
import { recordOp, type OctapOpRow } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { statusGuard } from "@/lib/octap/status";
import { reverseOnce } from "@/lib/orders/reversal";
import {
  adoptTransaction,
  findTransaction,
  getOrderView,
  loadOrder,
  OrderError,
  type OrderRow,
} from "@/lib/orders/service";
import type {
  FinalizeBody,
  OrderView,
  RedeemErrorCode,
  RedeemQuote,
  RedeemState,
  ReserveResponse,
} from "@/lib/orders/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Points at checkout: reserve on the server → the customer signs on their device →
 * finalize on the server → the discount goes on the order. The store's API key can
 * reserve, but only the customer's signature spends.
 *
 * Keys: `redeem-<orderId>-<n>` for the reserve, `<reserve key>:finalize-<m>` for
 * each attempt to finalize it. `n` comes from `octap_ops`, never from the browser. It stays the same
 * while the hold is open and the amount is unchanged, and goes up only when:
 * - the last reserve FAILED (Core released the hold, or definitely refused it), or
 * - the amount changed and no finalize for the current `n` is pending or unknown.
 * A finalize still being resolved blocks a new `n`: a second hold could then be spent too.
 */

/** Core keeps an unsigned hold's points for 30 minutes before it releases them. */
const HOLD_RELEASE_MS = 30 * 60 * 1000;

export class RedeemError extends Error {
  constructor(
    readonly status: number,
    readonly code: RedeemErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RedeemError";
  }
}

function pointValueMinor(): number {
  const env = getOctapServerEnv();
  if (!env) throw new NotConfiguredError("octap");
  return env.pointValueMinor;
}

const reserveKey = (orderId: string, n: number) => `redeem-${orderId}-${n}`;
/**
 * Core's finalize takes no idempotency key, so each attempt gets its own op row:
 * `<reserve key>:finalize-<m>`. A row whose answer never came is reused by the retry.
 */
const finalizeKey = (key: string, attempt: number) => `${key}:finalize-${attempt}`;

interface RedeemOps {
  reserves: OctapOpRow[];
  finalizes: OctapOpRow[];
}

async function loadRedeemOps(orderId: string): Promise<RedeemOps> {
  const { data, error } = await getSupabaseAdmin()
    .from("octap_ops")
    .select("*")
    .eq("order_id", orderId)
    .in("kind", ["redeem_reserve", "redeem_finalize"])
    .order("created_at", { ascending: true })
    .returns<OctapOpRow[]>();
  if (error) throw new Error(`Could not load redeem ops of order ${orderId}: ${error.message}`);
  const ops = data ?? [];
  return {
    reserves: ops.filter((op) => op.kind === "redeem_reserve"),
    finalizes: ops.filter((op) => op.kind === "redeem_finalize"),
  };
}

const reserveRequest = (op: OctapOpRow) => op.request as ReservePosRedemptionRequest;
const reserveResponse = (op: OctapOpRow) => (op.response ?? null) as Partial<ReservePosRedemptionResponse> | null;
const errorOf = (op: OctapOpRow) => (op.error ?? null) as { statusCode?: number; message?: string } | null;

/** Sent, and no answer stored: the outcome is unknown. */
function isUnknown(op: OctapOpRow): boolean {
  return (op.status === "PENDING" || op.status === null) && op.response == null;
}

/** Every finalize attempt for this hold, oldest first. */
function finalizesOf(reserve: OctapOpRow, ops: RedeemOps): OctapOpRow[] {
  return ops.finalizes.filter((op) => (op.request as { reserveKey?: string }).reserveKey === reserve.idempotency_key);
}

/**
 * True when this hold may have been spent and we don't know yet: its finalize has no
 * answer, or Core answered the reserve with "a finalize is still being resolved".
 */
function spendInFlight(reserve: OctapOpRow, ops: RedeemOps): boolean {
  if (finalizesOf(reserve, ops).some(isUnknown)) return true;
  const error = errorOf(reserve);
  return isUnknown(reserve) && error?.statusCode === 409 && /being resolved/i.test(error.message ?? "");
}

async function setOpStatus(op: OctapOpRow | undefined, status: "CONFIRMED" | "FAILED"): Promise<void> {
  if (!op || op.status === status) return;
  const { error } = await getSupabaseAdmin()
    .from("octap_ops")
    .update({ status })
    .eq("id", op.id)
    .or(statusGuard(status, "webhook"));
  if (error) console.error(`Could not set op ${op.id} to ${status}`, error.message);
}

/** The goods total points can still pay for: the subtotal less the vouchers used at checkout. */
function goodsAfterVoucher(order: OrderRow): number {
  return Math.max(0, order.subtotal_minor - order.voucher_discount_minor);
}

/**
 * Puts the reserved discount on the order: one guarded update, so it lands once, and
 * only on a pending order without a discount. Points and discount come from the
 * reserve request the server made, never from the browser.
 */
async function applyDiscount(order: OrderRow, reserve: OctapOpRow): Promise<void> {
  const { pointsAmount, discountAmount } = reserveRequest(reserve);
  const { error } = await getSupabaseAdmin()
    .from("orders")
    .update({
      points_redeemed: pointsAmount,
      // VND has no minor unit, so the major-unit discountAmount is also discount_minor
      discount_minor: discountAmount,
      // vouchers (applied first) have already taken their share of the goods
      total_paid_minor: Math.max(0, goodsAfterVoucher(order) - discountAmount),
    })
    .eq("id", order.id)
    .eq("status", "pending")
    .eq("discount_minor", 0);
  if (error) throw new Error(`Could not apply the points discount to order ${order.id}: ${error.message}`);
}

/**
 * Settles a hold whose spend is in flight from Core's own record of it: CONFIRMED puts
 * the discount on the order, FAILED frees the order for a new reservation. Returns true
 * while the outcome is still unknown.
 */
async function resolveSpend(order: OrderRow, reserve: OctapOpRow, ops: RedeemOps): Promise<boolean> {
  const tx = await findTransaction(
    order.member_id,
    (t) => (reserve.transaction_id ? t.id === reserve.transaction_id : t.idempotencyKey === reserve.idempotency_key),
  );
  if (!tx || tx.status === "PENDING") return true;

  const unanswered = finalizesOf(reserve, ops).filter(isUnknown);
  if (tx.status === "CONFIRMED") {
    await applyDiscount(order, reserve);
    await setOpStatus(reserve, "CONFIRMED");
  } else if (tx.status === "FAILED") {
    await setOpStatus(reserve, "FAILED");
  }
  for (const finalize of unanswered) await adoptTransaction(finalize, tx);
  return false;
}

/** The last reservation, with any spend in flight resolved first. */
async function settleLatest(order: OrderRow): Promise<{ ops: RedeemOps; latest: OctapOpRow | undefined; checking: boolean }> {
  let ops = await loadRedeemOps(order.id);
  let latest = ops.reserves.at(-1);
  let checking = false;
  if (latest && spendInFlight(latest, ops)) {
    checking = await resolveSpend(order, latest, ops);
    ops = await loadRedeemOps(order.id);
    latest = ops.reserves.at(-1);
  }
  return { ops, latest, checking };
}

/**
 * An item sold out before the order was paid: the points spent on it go back to the customer,
 * through the refund's own reversal key `refund-redeem-<orderId>`, so trying again (or a refund
 * later) never returns them twice. Once returned, the order loses its points discount.
 * - `none`: no points were spent on the order;
 * - `returned`: they are back;
 * - `pending`: Core's answer was unclear or a refusal; the next Pay tries again with the same key.
 */
export async function returnRedeemedPoints(order: OrderRow): Promise<"none" | "returned" | "pending"> {
  if (order.discount_minor <= 0) return "none";
  const db = getSupabaseAdmin();
  const { data: spend, error } = await db
    .from("octap_ops")
    .select("transaction_id")
    .eq("kind", "redeem_reserve")
    .eq("order_id", order.id)
    .eq("status", "CONFIRMED")
    .not("transaction_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ transaction_id: string }>();
  if (error) throw new Error(`Could not read the points spent on order ${order.id}: ${error.message}`);
  if (!spend) return "none";

  const outcome = await reverseOnce(
    spend.transaction_id,
    `refund-redeem-${order.id}`,
    order.member_id,
    order.id,
    "Item sold out before payment",
  );
  if (!outcome.ok) return "pending";

  const { error: updateError } = await db
    .from("orders")
    .update({
      points_redeemed: 0,
      discount_minor: 0,
      total_paid_minor: Math.max(0, order.subtotal_minor - order.voucher_discount_minor),
    })
    .eq("id", order.id)
    .eq("status", "pending");
  if (updateError) throw new Error(`Could not clear the points discount of order ${order.id}: ${updateError.message}`);
  return "returned";
}

/** Called before payment: a redemption still settling could change the total afterwards. */
export async function assertNoRedemptionInFlight(order: OrderRow): Promise<void> {
  const { checking } = await settleLatest(order);
  if (checking) {
    throw new OrderError(409, "redemption_checking", "Your points are still being confirmed. Wait a moment, then pay.");
  }
}

// ---------------------------------------------------------------------------
// Quote
// ---------------------------------------------------------------------------

export async function getRedeemQuote(orderId: string, memberId: string): Promise<RedeemQuote> {
  let order = await loadOrder(orderId, memberId);
  const pointValue = pointValueMinor();

  let state: RedeemState;
  let latest: OctapOpRow | undefined;
  if (order.discount_minor > 0) {
    state = "applied";
  } else if (order.status !== "pending") {
    state = "closed";
  } else {
    const settled = await settleLatest(order);
    latest = settled.latest;
    order = await loadOrder(orderId, memberId);
    state = order.discount_minor > 0 ? "applied" : settled.checking ? "checking" : "open";
  }

  const balance = await getOctapClient().getBalance(memberId);
  const coverable = Math.floor(goodsAfterVoucher(order) / pointValue);
  const maxPoints = state === "open" ? Math.max(0, Math.min(balance.confirmedBalance, coverable)) : 0;

  // an unsigned hold still keeps its points for a while; say so instead of a smaller balance
  let heldPoints: number | null = null;
  if (state === "open" && latest && latest.status === "PENDING" && reserveResponse(latest)?.digest) {
    if (Date.now() - Date.parse(latest.created_at) < HOLD_RELEASE_MS) heldPoints = reserveRequest(latest).pointsAmount;
  }

  return {
    state,
    pointValueMinor: pointValue,
    confirmedBalance: balance.confirmedBalance,
    maxPoints,
    creditAccountOpen: balance.creditAccountId != null,
    heldPoints,
  };
}

// ---------------------------------------------------------------------------
// Reserve
// ---------------------------------------------------------------------------

function reserveRefusal(error: unknown): RedeemError {
  if (error instanceof OctaApiError) {
    const message = error.message ?? "";
    if (error.statusCode === 402) {
      return new RedeemError(402, "license", "The store's OctaP license doesn't allow redeeming points right now.");
    }
    if (error.statusCode === 400 && /insufficient/i.test(message)) {
      return new RedeemError(409, "not_enough_points", "You don't have enough confirmed points for that.");
    }
    if (error.statusCode === 400 && /CreditAccount|Sui address/i.test(message)) {
      return new RedeemError(
        409,
        "no_credit_account",
        "Your points account opens with your first earn. Earn once, then use points.",
      );
    }
    if (error.statusCode === 409 && /being resolved/i.test(message)) {
      return new RedeemError(409, "checking", "Your last points approval is still being confirmed. Try again shortly.");
    }
    return new RedeemError(502, "octap_error", `OctaP refused the reservation: ${message}`);
  }
  // network, aborted, 5xx: the reservation may exist; a retry with the same key is safe
  return new RedeemError(502, "octap_error", "Could not reach OctaP. Try again: retrying never spends twice.");
}

async function callReserve(order: OrderRow, key: string, points: number, discount: number) {
  const request: ReservePosRedemptionRequest = {
    organizationEndUserId: order.member_id,
    pointsAmount: points,
    discountAmount: discount,
    currency: "VND",
    orderReference: order.id,
    idempotencyKey: key,
  };
  try {
    return await recordOp("redeem_reserve", key, request, () => getOctapClient().reservePosRedemption(request), {
      memberId: order.member_id,
      orderId: order.id,
    });
  } catch (error) {
    throw reserveRefusal(error);
  }
}

export async function reserveRedemption(orderId: string, memberId: string, body: unknown): Promise<ReserveResponse> {
  const order = await loadOrder(orderId, memberId);
  if (order.discount_minor > 0) throw new RedeemError(409, "not_open", "Points are already applied to this order.");
  if (order.status !== "pending") throw new RedeemError(409, "not_open", "Points can only be used before payment.");

  const points = (body as { points?: unknown } | null)?.points;
  const pointValue = pointValueMinor();
  const coverable = Math.floor(goodsAfterVoucher(order) / pointValue);
  if (typeof points !== "number" || !Number.isInteger(points) || points < 1 || points > coverable) {
    throw new RedeemError(400, "invalid_points", `Choose between 1 and ${coverable} points.`);
  }
  const discount = points * pointValue;

  const { ops, latest, checking } = await settleLatest(order);
  if (checking) {
    throw new RedeemError(409, "checking", "Your last points approval is still being confirmed. Try again shortly.");
  }
  const fresh = await loadOrder(orderId, memberId);
  if (fresh.discount_minor > 0) throw new RedeemError(409, "not_open", "Points are already applied to this order.");

  const reuse = !!latest && latest.status !== "FAILED" && reserveRequest(latest).pointsAmount === points;
  let key = reuse ? latest.idempotency_key : reserveKey(order.id, ops.reserves.length + 1);
  let response: ReservePosRedemptionResponse = await callReserve(order, key, points, discount);

  if (response.status === "FAILED" && reuse) {
    // Core released the unsigned hold (or its spend failed): that key is spent, take the next one
    key = reserveKey(order.id, ops.reserves.length + 1);
    response = await callReserve(order, key, points, discount);
  }

  if (response.status === "CONFIRMED") {
    // an earlier finalize under this key landed but its answer was lost: the points are spent
    const op = (await loadRedeemOps(order.id)).reserves.find((r) => r.idempotency_key === key);
    if (op) await applyDiscount(order, op);
    throw new RedeemError(409, "not_open", "Points are already applied to this order.");
  }
  if (response.status !== "PENDING" || !response.digest || !response.transactionBytes) {
    throw new RedeemError(502, "octap_error", "OctaP did not return a transaction to sign. Try again.");
  }

  return { digest: response.digest, transactionBytes: response.transactionBytes, pointsAmount: points, discountMinor: discount };
}

// ---------------------------------------------------------------------------
// Finalize
// ---------------------------------------------------------------------------

function finalizeRefusal(error: unknown): RedeemError {
  if (error instanceof OctaApiError) {
    const message = error.message ?? "";
    if (error.statusCode === 404) {
      return new RedeemError(410, "reservation_expired", "The approval window passed. Choose your points again.");
    }
    if (error.statusCode === 409 && /released/i.test(message)) {
      return new RedeemError(410, "reservation_expired", "The reserved points were released. Choose your points again.");
    }
    if (error.statusCode === 409) {
      return new RedeemError(409, "checking", "Your points approval is being confirmed. This takes a moment.");
    }
    if (error.statusCode === 402) {
      return new RedeemError(402, "license", "The store's OctaP license doesn't allow redeeming points right now.");
    }
    if (error.statusCode === 400) {
      return new RedeemError(409, "redeem_failed", "The points could not be spent, and none were taken. Try again.");
    }
    if (error.statusCode >= 500) {
      return new RedeemError(409, "checking", "Your points approval is being confirmed. This takes a moment.");
    }
    return new RedeemError(502, "octap_error", `OctaP refused the redemption: ${message}`);
  }
  // network or aborted: the signed transaction may have landed
  return new RedeemError(409, "checking", "Your points approval is being confirmed. This takes a moment.");
}

export async function finalizeRedemption(orderId: string, memberId: string, body: unknown): Promise<OrderView> {
  const { digest, signature } = (body ?? {}) as Partial<FinalizeBody>;
  if (typeof digest !== "string" || !digest || typeof signature !== "string" || !signature) {
    throw new RedeemError(400, "invalid_points", "A signed transaction is required.");
  }

  const order = await loadOrder(orderId, memberId);
  if (order.discount_minor > 0) return getOrderView(order.id); // already applied: a repeat is a no-op
  if (order.status !== "pending") throw new RedeemError(409, "not_open", "Points can only be used before payment.");

  // the reservation must be this order's own; its amounts come from the server's request
  const ops = await loadRedeemOps(order.id);
  const reserve = ops.reserves.find((op) => reserveResponse(op)?.digest === digest);
  if (!reserve) {
    // a stale approval: its hold was replaced or released (a released hold's op no longer
    // carries the digest), or it belongs to another order. Nothing is sent to OctaP.
    throw new RedeemError(410, "reservation_expired", "This approval is no longer valid. Choose your points again.");
  }

  const attempts = finalizesOf(reserve, ops);
  const last = attempts.at(-1);
  const key = last && isUnknown(last) ? last.idempotency_key : finalizeKey(reserve.idempotency_key, attempts.length + 1);
  let result: FinalizePosRedemptionResponse;
  try {
    result = await recordOp(
      "redeem_finalize",
      key,
      { digest, reserveKey: reserve.idempotency_key }, // never the signature
      () => getOctapClient().finalizePosRedemption({ digest, signature }),
      { memberId, orderId: order.id },
    );
  } catch (error) {
    throw finalizeRefusal(error);
  }
  if (result.status === "FAILED") {
    await setOpStatus(reserve, "FAILED");
    throw new RedeemError(409, "redeem_failed", "The points could not be spent, and none were taken. Try again.");
  }

  await applyDiscount(order, reserve);
  await setOpStatus(reserve, "CONFIRMED");
  return getOrderView(order.id);
}
