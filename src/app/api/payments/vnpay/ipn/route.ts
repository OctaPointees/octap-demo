import { handleVnpayIpn } from "@/lib/payments/vnpay-ipn";
import { IPN_REPLY } from "@/lib/payments/vnpay-sign";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * VNPay's IPN: a public GET VNPay calls server to server after a payment. Its signature,
 * not a session, authenticates it. Always answers 200 with `{ RspCode, Message }`.
 */
export async function GET(req: Request) {
  let reply;
  try {
    reply = await handleVnpayIpn(new URL(req.url).searchParams);
  } catch (error) {
    console.error("VNPay IPN failed", error instanceof Error ? error.message : error);
    reply = IPN_REPLY.unknownError;
  }
  return Response.json(reply, { headers: { "cache-control": "no-store" } });
}
