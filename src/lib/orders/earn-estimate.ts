/** What `GET /api/earn-rate` answers. */
export interface EarnRate {
  /** Points per amount, in basis points: 100 is 1 point per 100 ₫. */
  earnBps: number;
  /** The store's campaign while its boost is live; `null` otherwise. */
  campaign: { name: string; multiplierBps: number } | null;
}

/** The customer's membership level and its boost (`10000` is 1x, no extra points). */
export interface EarnLevel {
  name: string;
  multiplierBps: number;
}

/** 1x: no boost. */
const BASE_MULTIPLIER_BPS = 10_000;
/** OctaP caps an earn's whole boost at 10x (`MEMBERSHIP_MAX_MULTIPLIER_BPS` in @octap/contracts). */
export const MAX_MULTIPLIER_BPS = 100_000;

/**
 * The whole boost an earn gets, in basis points. OctaP adds the extras of the live campaign and the
 * customer's level, not multiplies them: 2x and 1.5x give 2.5x. Capped at 10x.
 */
export function earnMultiplierBps(rate: EarnRate, level: EarnLevel | null = null): number {
  const extra = (bps: number | undefined) => Math.max(0, (bps ?? BASE_MULTIPLIER_BPS) - BASE_MULTIPLIER_BPS);
  return Math.min(
    MAX_MULTIPLIER_BPS,
    BASE_MULTIPLIER_BPS + extra(rate.campaign?.multiplierBps) + extra(level?.multiplierBps),
  );
}

/**
 * About how many points an order earns: the earn runs on the goods total after discounts
 * (`totalPaidMinor`, shipping excluded), at the program's rate and the boost of a live campaign and
 * the customer's level. OctaP computes the real amount when the order is paid, so this is shown as
 * an estimate.
 */
export function estimateEarn(totalPaidMinor: number, rate: EarnRate, level: EarnLevel | null = null): number {
  if (totalPaidMinor <= 0 || rate.earnBps <= 0) return 0;
  const base = Math.floor((totalPaidMinor * rate.earnBps) / 10_000);
  const multiplier = earnMultiplierBps(rate, level);
  return multiplier === BASE_MULTIPLIER_BPS ? base : Math.floor((base * multiplier) / 10_000);
}

/** The rate as a percentage of the amount, e.g. "1%" or "0.5%". */
export function formatEarnPercent(earnBps: number): string {
  return `${Number((earnBps / 100).toFixed(2))}%`;
}

/** A boost in basis points as a multiplier, e.g. "1.5×". */
export function formatMultiplier(multiplierBps: number): string {
  return `${Number((multiplierBps / 10_000).toFixed(2))}×`;
}
