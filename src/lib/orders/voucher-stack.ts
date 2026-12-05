import { formatVnd } from "@/lib/money";

/**
 * How vouchers stack on one order: the store's rule, since OctaP leaves the discount to the
 * merchant. No server-only imports: the rules are pure, and tested on their own.
 */

/** The most vouchers one order takes. The SDK allows 5 in one use; the store keeps it to 3. */
export const MAX_ORDER_VOUCHERS = 3;

/** What a voucher's discount is computed from. */
export interface VoucherTerms {
  discountType: "FIXED_AMOUNT" | "PERCENTAGE";
  /** The amount off in VND, or the percent off. */
  discountValue: number;
  /** A percent-off voucher's cap, in VND; `null` without one. */
  maxDiscountMinor: number | null;
}

/** The voucher fields of an OctaP ownership (`VoucherOwnershipDto["voucher"]`). */
export interface VoucherSource {
  discountType?: string | null;
  discountValue?: string | number | null;
  terms?: unknown;
}

const positive = (value: unknown): number | null => {
  const n = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * The terms of `voucher` for an order of `goodsMinor`, or why it can't be used on it: a voucher
 * that isn't money off, or a `minOrderVnd` the goods don't reach.
 */
export function readVoucherTerms(
  voucher: VoucherSource | null | undefined,
  goodsMinor: number,
): { ok: true; terms: VoucherTerms } | { ok: false; reason: string } {
  const terms = (voucher?.terms ?? {}) as Record<string, unknown>;
  const minOrder = positive(terms.minOrderVnd);
  if (minOrder !== null && goodsMinor < minOrder) {
    return { ok: false, reason: `For orders from ${formatVnd(minOrder)}.` };
  }
  const value = positive(voucher?.discountValue);
  if (value === null || (voucher?.discountType !== "FIXED_AMOUNT" && voucher?.discountType !== "PERCENTAGE")) {
    return { ok: false, reason: "This voucher isn't money off an order." };
  }
  return {
    ok: true,
    terms: { discountType: voucher.discountType, discountValue: value, maxDiscountMinor: positive(terms.maxDiscountVnd) },
  };
}

/**
 * What each voucher takes off `goodsMinor`, in the order given. Amount-off vouchers come off
 * first, each at most what is left. Then each percent-off voucher, in the order given, takes its
 * percent of what is left (rounded down), within its cap. The total never passes the goods.
 */
export function stackDiscounts(goodsMinor: number, vouchers: readonly VoucherTerms[]): number[] {
  const discounts = vouchers.map(() => 0);
  let left = Math.max(0, goodsMinor);
  for (const pass of ["FIXED_AMOUNT", "PERCENTAGE"] as const) {
    vouchers.forEach((v, i) => {
      if (v.discountType !== pass) return;
      let off =
        pass === "FIXED_AMOUNT"
          ? Math.round(v.discountValue)
          : Math.floor((left * Math.min(v.discountValue, 100)) / 100);
      if (pass === "PERCENTAGE" && v.maxDiscountMinor !== null) off = Math.min(off, v.maxDiscountMinor);
      off = Math.min(off, left);
      discounts[i] = off;
      left -= off;
    });
  }
  return discounts;
}

/** The sum of {@link stackDiscounts}. */
export function stackedTotal(goodsMinor: number, vouchers: readonly VoucherTerms[]): number {
  return stackDiscounts(goodsMinor, vouchers).reduce((sum, d) => sum + d, 0);
}
