import "server-only";

import { getVnpayEnv, NotConfiguredError } from "@/lib/env";
import type { PaymentProvider } from "@/lib/payments/types";
import {
  buildPaymentUrl,
  formatVnpDate,
  readResult,
  toOrderInfo,
  toTxnRef,
  toVnpAmount,
  VNPAY_VERSION,
  verifySignature,
  vnpParams,
} from "@/lib/payments/vnpay-sign";

/** How long the VNPay payment page stays valid. */
const PAYMENT_WINDOW_MS = 15 * 60 * 1000;

/**
 * VNPay sandbox. `start` only sends the customer to VNPay's page: the order is paid,
 * and earns, when VNPay's IPN (`/api/payments/vnpay/ipn`) confirms it, never from
 * the return page the browser lands on.
 */
export const vnpayPaymentProvider: PaymentProvider = {
  name: "vnpay",

  async start(order) {
    const env = getVnpayEnv();
    if (!env) throw new NotConfiguredError("vnpay");
    const now = new Date();
    const url = buildPaymentUrl(
      env.url,
      {
        vnp_Version: VNPAY_VERSION,
        vnp_Command: "pay",
        vnp_TmnCode: env.tmnCode,
        vnp_Amount: toVnpAmount(order.amountMinor),
        vnp_CurrCode: "VND",
        vnp_TxnRef: toTxnRef(order.id),
        vnp_OrderInfo: toOrderInfo(order.description),
        vnp_OrderType: "other",
        vnp_Locale: "vn",
        vnp_ReturnUrl: env.returnUrl,
        // the adapter gets no request, and VNPay only records this address
        vnp_IpAddr: "127.0.0.1",
        vnp_CreateDate: formatVnpDate(now),
        vnp_ExpireDate: formatVnpDate(new Date(now.getTime() + PAYMENT_WINDOW_MS)),
      },
      env.hashSecret,
    );
    return { redirectUrl: url };
  },

  async verifyCallback(req) {
    const env = getVnpayEnv();
    if (!env) throw new NotConfiguredError("vnpay");
    const params = vnpParams(new URL(req.url).searchParams);
    if (!verifySignature(params, env.hashSecret)) throw new Error("VNPay callback has an invalid signature.");
    const result = readResult(params);
    if (!result.orderId) throw new Error("VNPay callback has no order reference.");
    return { orderId: result.orderId, ok: result.success };
  },
};
