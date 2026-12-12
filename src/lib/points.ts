// Grouped with dots, the way OctaP and the store write every amount (2.000 points, 100.000 ₫).
const points = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

/** Formats a whole number of OctaP points. */
export function formatPoints(value: number | null | undefined): string {
  return points.format(value ?? 0);
}
