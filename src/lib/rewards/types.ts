/**
 * Shapes the rewards routes return to the browser. Kept free of server imports so
 * client components can use them.
 */

import { formatVnd } from "@/lib/money";

export type OwnershipStatus = "AVAILABLE" | "RESERVED" | "REDEEMED" | "EXPIRED" | "CANCELLED";

/** One voucher in the catalog: only what a shopper needs to see. */
export interface CatalogVoucher {
  id: string;
  title: string;
  description: string | null;
  pointsCost: number;
  discountType: string | null;
  discountValue: string | null;
  /** `null` is no limit. */
  perMemberLimit: number | null;
  /** `null` is unlimited supply. */
  remaining: number | null;
  /** When claims open; `null` when they already could from the start. OctaP refuses a claim before it. */
  startsAt: string | null;
  expiresAt: string | null;
  validForDays: number | null;
}

/** A claim as the browser needs it, including the bytes to sign while RESERVED. */
export interface ClaimView {
  ownershipId: string;
  voucherId: string;
  serialCode: string;
  status: OwnershipStatus;
  pointsCost: number | null;
  pointsDeducted: number;
  digest: string | null;
  transactionBytes: string | null;
  expiresAt: string | null;
}

/** One voucher the signed-in member holds. */
export interface MemberVoucher {
  ownershipId: string;
  voucherId: string;
  serialCode: string;
  status: OwnershipStatus;
  claimedAt: string;
  redeemedAt: string | null;
  expiresAt: string | null;
  title: string;
  description: string | null;
  discountType: string | null;
  discountValue: string | null;
  pointsCost: number | null;
}

/** What the use route returns: the bytes the customer's device signs, once for all its vouchers. */
export interface UseView {
  vouchers: { ownershipId: string; serialCode: string; title: string }[];
  digest: string;
  transactionBytes: string;
}

/**
 * Refusal codes the rewards routes send as `{ error, message }`. The message is
 * already written for the shopper.
 */
export type RewardsErrorCode =
  | "limit_reached"
  | "insufficient_points"
  | "voucher_unavailable"
  | "voucher_not_started"
  | "already_used"
  | "voucher_expired"
  | "voucher_cancelled"
  | "in_progress"
  | "rate_limited"
  | "not_found"
  | "invalid_request";

/** Human text for a discount, e.g. "10% off", "12.5% off" or "50.000 ₫ off". */
export function describeDiscount(type: string | null, value: string | null): string | null {
  if (!type) return null;
  if (type === "FREE_ITEM") return value ? `Free ${value}` : "Free item";
  if (!value) return null;
  if (type === "PERCENTAGE") {
    // OctaP sends a decimal string ("20.00"); show it without trailing zeros
    const percent = Number(value);
    return Number.isFinite(percent) ? `${percent}% off` : `${value}% off`;
  }
  if (type === "FIXED_AMOUNT") {
    const amount = Number(value);
    return Number.isSafeInteger(amount) ? `${formatVnd(amount)} off` : `${value} off`;
  }
  return null;
}

/** Whether claims for `voucher` have opened: no start date, or one at or before `now`. */
export function hasStarted(voucher: Pick<CatalogVoucher, "startsAt">, now: number = Date.now()): boolean {
  if (!voucher.startsAt) return true;
  const startsAt = Date.parse(voucher.startsAt);
  return !Number.isFinite(startsAt) || startsAt <= now;
}

/**
 * The catalog in the order the shopper sees it: vouchers open now first, cheapest first; then the
 * scheduled ones, the soonest to open first.
 */
export function orderCatalog(vouchers: readonly CatalogVoucher[], now: number = Date.now()): CatalogVoucher[] {
  const open = vouchers.filter((v) => hasStarted(v, now)).sort((a, b) => a.pointsCost - b.pointsCost);
  const scheduled = vouchers
    .filter((v) => !hasStarted(v, now))
    .sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!));
  return [...open, ...scheduled];
}
