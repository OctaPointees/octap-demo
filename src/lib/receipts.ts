/** Where OctaP shows receipts when the store doesn't set `NEXT_PUBLIC_OCTAP_RECEIPT_URL`. */
export const DEFAULT_RECEIPT_URL = "https://me.octap.biz";

/** The public receipt of one voucher copy, on OctaP's receipt site. */
export function voucherReceiptUrl(base: string, serialCode: string): string {
  return `${base.replace(/\/+$/, "")}/r/${encodeURIComponent(serialCode)}`;
}
