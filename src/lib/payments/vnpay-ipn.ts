import "server-only";

import { getVnpayEnv } from "@/lib/env";
import { markPaidAndEarn, releaseOrderStock, type OrderRow } from "@/lib/orders/service";
import { IPN_REPLY, readResult, verifySignature, vnpParams, type IpnReply } from "@/lib/payments/vnpay-sign";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Handles one VNPay IPN (server to server). The only place a VNPay payment marks an
 * order paid and earns points.
 *
 * 1. A bad or missing `vnp_SecureHash` → 97. Nothing is read or written.
 * 2. No such VNPay order → 01. An amount other than the order's `total_paid_minor` → 04.
 * 3. An order no longer awaiting payment → 02, so VNPay stops retrying. A paid order
 *    still gets `markPaidAndEarn`, which only makes sure its single earn exists.
 * 4. Paid (`vnp_ResponseCode` and `vnp_TransactionStatus` both 00) → `markPaidAndEarn`.
 *    Anything else (cancelled, failed) → `payment_failed`, no earn. Both reply 00.
 *
 * A repeated or concurrent IPN can't earn twice: `awaiting_payment → paid` is one
 * conditional update, and the earn runs under the order's own key (`earn-<orderId>`).
 */
export async function handleVnpayIpn(query: URLSearchParams): Promise<IpnReply> {
  const env = getVnpayEnv();
  if (!env) {
    console.error("VNPay IPN received, but VNPAY_* is not configured");
    return IPN_REPLY.unknownError;
  }

  const params = vnpParams(query);
  if (!verifySignature(params, env.hashSecret)) return IPN_REPLY.invalidSignature;
  if (params.vnp_TmnCode !== env.tmnCode) return IPN_REPLY.orderNotFound;

  const result = readResult(params);
  if (!result.orderId) return IPN_REPLY.orderNotFound;

  const db = getSupabaseAdmin();
  const { data: order, error } = await db
    .from("orders")
    .select("id, status, charge_minor, payment_provider")
    .eq("id", result.orderId)
    .maybeSingle<Pick<OrderRow, "id" | "status" | "charge_minor" | "payment_provider">>();
  if (error) throw new Error(`Could not load order ${result.orderId}: ${error.message}`);
  if (!order || order.payment_provider !== "vnpay") return IPN_REPLY.orderNotFound;
  // VNPay charged the goods after any points discount plus shipping (`charge_minor`).
  if (result.amountMinor !== order.charge_minor) return IPN_REPLY.invalidAmount;

  if (order.status !== "awaiting_payment") {
    if (order.status === "paid") await markPaidAndEarn(order.id);
    if (order.status === "payment_failed" && result.success) {
      // Paid after the store gave up on it (release_stale_holds, 30 minutes): the customer was
      // charged for an order that shows failed and has no stock. Keep VNPay's reference and say
      // so loudly, so the money can be refunded by hand in the merchant portal.
      if (result.transactionNo && result.transactionNo !== "0") {
        await db.from("orders").update({ payment_ref: result.transactionNo }).eq("id", order.id).is("payment_ref", null);
      }
      console.error(
        `VNPay confirmed a payment for order ${order.id} after it was released as payment_failed ` +
          `(VNPay ref ${result.transactionNo ?? "unknown"}, ${order.charge_minor} VND): refund it by hand.`,
      );
    }
    return IPN_REPLY.alreadyConfirmed;
  }

  if (result.success) {
    if (result.transactionNo && result.transactionNo !== "0") {
      const { error: refError } = await db
        .from("orders")
        .update({ payment_ref: result.transactionNo })
        .eq("id", order.id)
        .eq("status", "awaiting_payment");
      if (refError) console.error(`Could not save VNPay ref for order ${order.id}`, refError.message);
    }
    await markPaidAndEarn(order.id);
    return IPN_REPLY.ok;
  }

  const { error: failError } = await db
    .from("orders")
    .update({ status: "payment_failed" })
    .eq("id", order.id)
    .eq("status", "awaiting_payment");
  if (failError) throw new Error(`Could not mark order ${order.id} payment_failed: ${failError.message}`);
  // The order took its stock when the customer paid; nothing was sold, so it goes back.
  await releaseOrderStock(order.id);
  return IPN_REPLY.ok;
}
