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

// ---------------------------------------------------------------------------
// Redeem points at checkout (OCT-389)
// ---------------------------------------------------------------------------

/**
 * Where the order's points redemption stands.
 * - `open`: points can be used on this order.
 * - `checking`: a signed redemption was sent and its outcome is not known yet.
 * - `applied`: the discount is on the order.
 * - `closed`: the order is past checkout, so points can no longer be used.
 */
export type RedeemState = "open" | "checking" | "applied" | "closed";

/** `GET /api/orders/:id/redeem`. */
export interface RedeemQuote {
  state: RedeemState;
  /** The store's value of one point, VND minor units. OctaP does not set it. */
  pointValueMinor: number;
  confirmedBalance: number;
  /** min(confirmed balance, points that cover the subtotal). 0 when nothing can be used. */
  maxPoints: number;
  /** False until the member's first earn opens their on-chain account. */
  creditAccountOpen: boolean;
  /** Points held by a reservation the customer has not signed yet, if any. */
  heldPoints: number | null;
}

/** Body of `POST /api/orders/:id/redeem/reserve`. The server works out the discount. */
export interface ReserveBody {
  points: number;
}

/** What the customer's device signs. */
export interface ReserveResponse {
  digest: string;
  transactionBytes: string;
  pointsAmount: number;
  discountMinor: number;
}

/** Body of `POST /api/orders/:id/redeem/finalize`. */
export interface FinalizeBody {
  digest: string;
  signature: string;
}

/**
 * Codes the redeem routes answer with, for the customer messages:
 * - `not_enough_points`: the confirmed balance doesn't cover the points.
 * - `no_credit_account`: no earn has opened the member's on-chain account yet.
 * - `reservation_expired`: the signing window passed; reserve again.
 * - `checking`: a signed redemption's outcome is not known yet.
 * - `license`: 402 from OctaP.
 */
export type RedeemErrorCode =
  | "invalid_points"
  | "not_open"
  | "not_enough_points"
  | "no_credit_account"
  | "reservation_expired"
  | "redeem_failed"
  | "checking"
  | "license"
  | "octap_error";
