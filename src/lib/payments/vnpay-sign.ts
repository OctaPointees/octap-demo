import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * VNPay (API 2.1.0) signing and parsing. Pure functions with no env or database, so
 * they can be checked against fixed vectors.
 *
 * Signing: take every `vnp_*` parameter except `vnp_SecureHash` and
 * `vnp_SecureHashType`, sort by key, form-encode keys and values (space as `+`, the
 * way VNPay's own samples do), join as `k=v&k=v`, and HMAC-SHA512 that string with
 * the merchant's hash secret (hex).
 */

export const VNPAY_VERSION = "2.1.0";

export type VnpParams = Record<string, string>;

const UNSIGNED = new Set(["vnp_SecureHash", "vnp_SecureHashType"]);

function encode(value: string): string {
  return encodeURIComponent(value).replace(/%20/g, "+");
}

/** The exact string VNPay signs. */
export function signData(params: VnpParams): string {
  return Object.keys(params)
    .filter((key) => key.startsWith("vnp_") && !UNSIGNED.has(key) && params[key] !== "")
    .sort()
    .map((key) => `${encode(key)}=${encode(params[key])}`)
    .join("&");
}

export function sign(params: VnpParams, hashSecret: string): string {
  return createHmac("sha512", hashSecret).update(signData(params), "utf8").digest("hex");
}

/** The payment page URL: the signed query plus `vnp_SecureHash`. */
export function buildPaymentUrl(baseUrl: string, params: VnpParams, hashSecret: string): string {
  return `${baseUrl}?${signData(params)}&vnp_SecureHash=${sign(params, hashSecret)}`;
}

/** The `vnp_*` parameters of a return or IPN query. */
export function vnpParams(query: URLSearchParams): VnpParams {
  const params: VnpParams = {};
  for (const [key, value] of query) if (key.startsWith("vnp_")) params[key] = value;
  return params;
}

/** True when `vnp_SecureHash` matches the other parameters (constant-time compare). */
export function verifySignature(params: VnpParams, hashSecret: string): boolean {
  const given = params.vnp_SecureHash?.toLowerCase();
  if (!given || !/^[0-9a-f]{128}$/.test(given)) return false;
  const expected = sign(params, hashSecret);
  return timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
}

/** `yyyyMMddHHmmss` in Vietnam time (GMT+7), as VNPay wants its dates. */
export function formatVnpDate(date: Date): string {
  const t = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}` +
    `${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}`
  );
}

/**
 * `vnp_TxnRef` for an order: its UUID without hyphens (32 hex characters), since
 * VNPay's reference is alphanumeric. `orderIdFromTxnRef` turns it back.
 */
export function toTxnRef(orderId: string): string {
  return orderId.replace(/-/g, "").toLowerCase();
}

export function orderIdFromTxnRef(ref: string | undefined): string | null {
  if (!ref || !/^[0-9a-fA-F]{32}$/.test(ref)) return null;
  const h = ref.toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** `vnp_OrderInfo` takes plain ASCII letters, digits and spaces only. */
export function toOrderInfo(text: string): string {
  const plain = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.slice(0, 255) || "Order payment";
}

/** VNPay amounts are VND × 100. */
export function toVnpAmount(amountMinor: number): string {
  return String(amountMinor * 100);
}

/** What a return or IPN query says about the payment. Check the signature first. */
export interface VnpayResult {
  orderId: string | null;
  /** VND minor units, or null when `vnp_Amount` is not a whole multiple of 100. */
  amountMinor: number | null;
  /** Paid: both `vnp_ResponseCode` and `vnp_TransactionStatus` are `00`. */
  success: boolean;
  /** `24` is "the customer cancelled". */
  responseCode: string | null;
  transactionStatus: string | null;
  /** VNPay's own transaction number; `0` or empty when nothing was charged. */
  transactionNo: string | null;
}

export function readResult(params: VnpParams): VnpayResult {
  const raw = params.vnp_Amount;
  const amount = raw && /^\d+$/.test(raw) ? Number(raw) : NaN;
  const amountMinor = Number.isSafeInteger(amount) && amount % 100 === 0 ? amount / 100 : null;
  const responseCode = params.vnp_ResponseCode ?? null;
  const transactionStatus = params.vnp_TransactionStatus ?? null;
  return {
    orderId: orderIdFromTxnRef(params.vnp_TxnRef),
    amountMinor,
    success: responseCode === "00" && transactionStatus === "00",
    responseCode,
    transactionStatus,
    transactionNo: params.vnp_TransactionNo || null,
  };
}

/** The IPN replies VNPay understands. VNPay retries until it gets one of these. */
export const IPN_REPLY = {
  ok: { RspCode: "00", Message: "Confirm Success" },
  orderNotFound: { RspCode: "01", Message: "Order not found" },
  alreadyConfirmed: { RspCode: "02", Message: "Order already confirmed" },
  invalidAmount: { RspCode: "04", Message: "Invalid amount" },
  invalidSignature: { RspCode: "97", Message: "Invalid signature" },
  unknownError: { RspCode: "99", Message: "Unknown error" },
} as const;

export type IpnReply = (typeof IPN_REPLY)[keyof typeof IPN_REPLY];
