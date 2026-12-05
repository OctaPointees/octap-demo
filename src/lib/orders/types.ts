/**
 * Order shapes shared by the API routes and the browser. Money is VND minor units.
 * No server-only imports here: client components import these types.
 */

export type OrderStatus = "pending" | "awaiting_payment" | "paid" | "payment_failed" | "refunded";

export interface OrderItemView {
  productId: string;
  /** `null` on an order placed before variants existed. */
  variantId: string | null;
  /** The product page's slug, for a link back; `null` if the product is gone. */
  slug: string | null;
  name: string;
  imageUrl: string | null;
  size: string | null;
  color: string | null;
  qty: number;
  unitMinor: number;
}

/** Who receives the order and where. */
export interface ShippingDetails {
  recipientName: string;
  phone: string;
  address: string;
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

/** One voucher on an order. */
export interface OrderVoucherView {
  ownershipId: string;
  title: string;
  discountMinor: number;
  state: "selected" | "used";
  /**
   * After a refund: `returned` when OctaP reissued it as a new voucher of the same kind,
   * `not_returned` when it refused (see `returnNote`). Null before.
   */
  returnState: "returned" | "not_returned" | null;
  returnNote: string | null;
}

export interface OrderView {
  id: string;
  status: OrderStatus;
  subtotalMinor: number;
  pointsRedeemed: number;
  discountMinor: number;
  /**
   * Vouchers at checkout, up to 3, in the order added; applied before points, never to the
   * shipping fee. `selected` already discounts the order; all of them are used on chain together
   * (one signature) when the customer pays.
   */
  vouchers: OrderVoucherView[];
  /** What the vouchers take off together. */
  voucherDiscountMinor: number;
  /** The goods total after the voucher and points discounts: what points are earned on. */
  totalPaidMinor: number;
  /** The flat shipping fee. It is paid, but earns no points. */
  shippingMinor: number;
  /** What the customer pays: `totalPaidMinor + shippingMinor`. */
  chargeMinor: number;
  /** `null` on an order placed before shipping existed. */
  shipping: ShippingDetails | null;
  paymentProvider: string | null;
  createdAt: string;
  items: OrderItemView[];
  earn: EarnView;
}

/** One row of `GET /api/orders`: the customer's orders, newest first. */
export interface OrderSummary {
  id: string;
  status: OrderStatus;
  createdAt: string;
  chargeMinor: number;
  itemCount: number;
  firstItemName: string | null;
  firstItemImageUrl: string | null;
  pointsRedeemed: number;
  /** The earn's confirmed points, or its estimate while pending; `null` when there is none. */
  pointsEarned: number | null;
  earnState: EarnState;
}

/**
 * Body of `POST /api/orders`: variant ids, quantities and the recipient. Prices, the shipping fee
 * and every total come from the server.
 */
export interface CreateOrderBody {
  items: { variantId: string; qty: number }[];
  shipping: ShippingDetails;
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
