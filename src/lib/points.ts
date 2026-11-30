const points = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Formats a whole number of OctaP points. */
export function formatPoints(value: number | null | undefined): string {
  return points.format(value ?? 0);
}
