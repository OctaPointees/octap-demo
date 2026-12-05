/** Shapes of vouchers at checkout, shared with the browser (no server-only imports). */

/** One of the customer's vouchers as the order page offers it. */
export interface OrderVoucherOption {
  ownershipId: string;
  serialCode: string;
  title: string;
  expiresAt: string | null;
  /** What it would take off this order on top of the vouchers already on it; `null` when it can't be added (see `reason`). */
  discountMinor: number | null;
  reason: string | null;
}

/**
 * - `open`: the order can take another voucher.
 * - `full`: it has as many vouchers as an order takes; remove one to add another.
 * - `applied`: its vouchers are used on chain.
 * - `closed`: not anymore (paid, or points are already applied: vouchers come first).
 */
export interface OrderVoucherQuote {
  state: "open" | "full" | "applied" | "closed";
  /** How many vouchers the order has, and the most it takes. */
  count: number;
  max: number;
  options: OrderVoucherOption[];
}
