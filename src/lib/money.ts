const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });

/** Formats VND minor units (đồng). VND has no decimals, so minor = major. */
export function formatVnd(minor: number | bigint): string {
  return vnd.format(typeof minor === "bigint" ? Number(minor) : minor);
}
