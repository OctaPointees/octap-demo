/**
 * Order shapes shared by the API routes and the browser. Money is VND minor units.
 * No server-only imports here: client components import these types.
 */

export type OrderStatus = "pending" | "awaiting_payment" | "paid" | "payment_failed" | "refunded";

export interface OrderItemView {
  productId: string;
  name: string;
  imageUrl: string | null;
  qty: number;
  unitMinor: number;
}

/**
 * Where the order's earn stands, derived from its `earn` ops in `octap_ops`.
 * - `none`: no earn yet (the order is not paid).
 * - `skipped`: nothing was paid (`total_paid_minor` is 0), so there is nothing to earn on.
 * - `checking`: the last earn call's outcome is unknown; the server re-reads it.
 * - `pending`: OctaP accepted the earn; the chain has not confirmed it yet.
 * - `confirmed`: the points are on the member's balance.
 * - `failed`: OctaP refused the earn, or the chain failed it. See `reason`.
 * - `reversed`: the earn was confirmed, then reversed (a refund, OCT-391).
 */
export type EarnState = "none" | "skipped" | "checking" | "pending" | "confirmed" | "failed" | "reversed";

/**
 * - `budget`: 422, the program's issuance budget can't cover the earn.
 * - `license`: 402, the merchant's OctaP license doesn't allow it.
 * - `too_small`: 400, the amount is too small to earn a point.
 * - `chain`: OctaP accepted the earn, then the chain failed it.
 * - `other`: any other refusal.
 */
export type EarnFailureReason = "budget" | "license" | "too_small" | "chain" | "other";

export interface EarnView {
  state: EarnState;
  reason: EarnFailureReason | null;
  /** Core's message for a refusal, shown under the friendly one. */
  message: string | null;
  transactionId: string | null;
  estimatedPoints: number | null;
  points: number | null;
  blockchainDigest: string | null;
  /** True when a new earn attempt (with a new idempotency key) makes sense. */
  canRetry: boolean;
}

export interface OrderView {
  id: string;
  status: OrderStatus;
  subtotalMinor: number;
  pointsRedeemed: number;
  discountMinor: number;
  totalPaidMinor: number;
  paymentProvider: string | null;
  createdAt: string;
  items: OrderItemView[];
  earn: EarnView;
}

/** Body of `POST /api/orders`: product ids and quantities only. Prices come from the server. */
export interface CreateOrderBody {
  items: { productId: string; qty: number }[];
}

/** Response of `POST /api/orders/:id/pay`. */
export interface PayResponse {
  order: OrderView;
  /** Set when the provider wants the browser to go somewhere (VNPay); the mock pays in place. */
  redirectUrl: string | null;
}
