/** Shapes of a voucher at checkout, shared with the browser (no server-only imports). */

/** One of the customer's vouchers as the order page offers it. */
export interface OrderVoucherOption {
  ownershipId: string;
  serialCode: string;
  title: string;
  expiresAt: string | null;
  /** What it takes off this order; `null` when it can't be used here (see `reason`). */
  discountMinor: number | null;
  reason: string | null;
}

/**
 * - `open`: the order can take a voucher.
 * - `applied`: it has one.
 * - `closed`: not anymore (paid, or points are already applied: a voucher comes first).
 */
export interface OrderVoucherQuote {
  state: "open" | "applied" | "closed";
  options: OrderVoucherOption[];
}
