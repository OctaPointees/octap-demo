import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { sign, toTxnRef, toVnpAmount, verifySignature, vnpParams, type VnpParams } from "@/lib/payments/vnpay-sign";

/**
 * IPN scenarios against the local Supabase (`.env.local`). OctaP is replaced by a fake
 * client that counts earns per idempotency key. Rows are created under random member
 * IDs and deleted afterwards: the local database is shared, so it is never reset.
 */

const earnCalls: string[] = [];
vi.mock("@/lib/octap/server", () => ({
  isOctapConfigured: () => true,
  getOctapClient: () => ({
    async earnPoints(req: { idempotencyKey: string; purchaseAmount: number }) {
      earnCalls.push(req.idempotencyKey);
      return {
        transactionId: `tx-${req.idempotencyKey}`,
        status: "PENDING",
        estimatedPoints: Math.floor(req.purchaseAmount / 1000),
        pointsEarned: null,
      };
    },
    async listTransactions() {
      return { items: [], nextCursor: null };
    },
  }),
}));

const SECRET = "IPNTESTSECRETIPNTESTSECRET123456";
const TMN = "DEMO0001";
const hasDb = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

describe.skipIf(!hasDb)("VNPay IPN (local Supabase)", () => {
  const member = randomUUID();
  // set in beforeAll, which a skipped suite never runs, so CI never touches Supabase
  let db: SupabaseClient;
  let handleVnpayIpn: (typeof import("@/lib/payments/vnpay-ipn"))["handleVnpayIpn"];
  let payOrder: (typeof import("@/lib/orders/service"))["payOrder"];

  beforeAll(async () => {
    db = (await import("@/lib/supabase/server")).getSupabaseAdmin();
    ({ handleVnpayIpn } = await import("@/lib/payments/vnpay-ipn"));
    ({ payOrder } = await import("@/lib/orders/service"));
    process.env.PAYMENT_PROVIDER = "vnpay";
    process.env.VNPAY_TMN_CODE = TMN;
    process.env.VNPAY_HASH_SECRET = SECRET;
    process.env.VNPAY_URL = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
    process.env.VNPAY_RETURN_URL = "http://localhost:3000/payments/vnpay/return";
  });
  beforeEach(() => {
    earnCalls.length = 0;
  });
  afterAll(async () => {
    await db.from("octap_ops").delete().eq("member_id", member);
    await db.from("orders").delete().eq("member_id", member);
  });

  async function newOrder(totalMinor: number, fields: Record<string, unknown> = {}) {
    const { data, error } = await db
      .from("orders")
      .insert({
        member_id: member,
        status: "awaiting_payment",
        payment_provider: "vnpay",
        subtotal_minor: totalMinor,
        total_paid_minor: totalMinor,
        ...fields,
      })
      .select("id")
      .single<{ id: string }>();
    if (error) throw new Error(error.message);
    return data.id;
  }

  async function order(id: string) {
    const { data } = await db.from("orders").select("status, payment_ref").eq("id", id).single();
    return data as { status: string; payment_ref: string | null };
  }

  async function earnOps(id: string) {
    const { data } = await db.from("octap_ops").select("idempotency_key").eq("order_id", id).eq("kind", "earn");
    return (data ?? []).map((r) => r.idempotency_key as string);
  }

  function ipn(orderId: string, amountMinor: number, overrides: VnpParams = {}, secret = SECRET) {
    const params: VnpParams = {
      vnp_TmnCode: TMN,
      vnp_Amount: toVnpAmount(amountMinor),
      vnp_BankCode: "NCB",
      vnp_OrderInfo: "Thread Co order",
      vnp_PayDate: "20261130235959",
      vnp_ResponseCode: "00",
      vnp_TransactionStatus: "00",
      vnp_TransactionNo: String(Math.floor(Math.random() * 1e8)),
      vnp_TxnRef: toTxnRef(orderId),
      ...overrides,
    };
    const query = new URLSearchParams(params);
    query.set("vnp_SecureHash", sign(params, secret));
    return query;
  }

  it("a paid IPN marks the order paid and earns once under earn-<orderId>", async () => {
    const id = await newOrder(250000);
    expect(await handleVnpayIpn(ipn(id, 250000))).toEqual({ RspCode: "00", Message: "Confirm Success" });
    expect((await order(id)).status).toBe("paid");
    expect((await order(id)).payment_ref).not.toBeNull();
    expect(earnCalls).toEqual([`earn-${id}`]);
    expect(await earnOps(id)).toEqual([`earn-${id}`]);

    // VNPay retries the same IPN: already confirmed, still one earn
    expect((await handleVnpayIpn(ipn(id, 250000))).RspCode).toBe("02");
    expect(new Set(earnCalls)).toEqual(new Set([`earn-${id}`]));
    expect(await earnOps(id)).toEqual([`earn-${id}`]);
  });

  it("concurrent duplicate IPNs still earn once", async () => {
    const id = await newOrder(120000);
    const query = ipn(id, 120000);
    const replies = await Promise.all([1, 2, 3].map(() => handleVnpayIpn(new URLSearchParams(query))));
    expect(replies.every((r) => r.RspCode === "00" || r.RspCode === "02")).toBe(true);
    expect((await order(id)).status).toBe("paid");
    expect(new Set(earnCalls)).toEqual(new Set([`earn-${id}`]));
    expect(await earnOps(id)).toEqual([`earn-${id}`]);
  });

  it("a bad hash is refused with 97 and changes nothing", async () => {
    const id = await newOrder(100000);
    expect((await handleVnpayIpn(ipn(id, 100000, {}, "wrong-secret"))).RspCode).toBe("97");
    const tampered = ipn(id, 100000);
    tampered.set("vnp_ResponseCode", "00");
    tampered.set("vnp_Amount", toVnpAmount(1000));
    expect((await handleVnpayIpn(tampered)).RspCode).toBe("97");
    const unsigned = ipn(id, 100000);
    unsigned.delete("vnp_SecureHash");
    expect((await handleVnpayIpn(unsigned)).RspCode).toBe("97");
    expect((await order(id)).status).toBe("awaiting_payment");
    expect(earnCalls).toEqual([]);
  });

  it("a signed IPN with the wrong amount is refused with 04", async () => {
    const id = await newOrder(100000);
    expect(await handleVnpayIpn(ipn(id, 99000))).toEqual({ RspCode: "04", Message: "Invalid amount" });
    expect((await order(id)).status).toBe("awaiting_payment");
    expect(earnCalls).toEqual([]);
  });

  it("a cancelled payment leaves the order payment_failed with no earn", async () => {
    const id = await newOrder(80000);
    const cancelled = { vnp_ResponseCode: "24", vnp_TransactionStatus: "02", vnp_TransactionNo: "0" };
    expect((await handleVnpayIpn(ipn(id, 80000, cancelled))).RspCode).toBe("00");
    expect(await order(id)).toEqual({ status: "payment_failed", payment_ref: null });
    expect((await handleVnpayIpn(ipn(id, 80000, cancelled))).RspCode).toBe("02");
    // a late "paid" IPN can't revive it either
    expect((await handleVnpayIpn(ipn(id, 80000))).RspCode).toBe("02");
    expect((await order(id)).status).toBe("payment_failed");
    expect(earnCalls).toEqual([]);
    expect(await earnOps(id)).toEqual([]);
  });

  it("an unknown order, another provider's order or another merchant code gets 01", async () => {
    expect((await handleVnpayIpn(ipn(randomUUID(), 1000))).RspCode).toBe("01");
    const mock = await newOrder(1000, { payment_provider: "mock" });
    expect((await handleVnpayIpn(ipn(mock, 1000))).RspCode).toBe("01");
    const id = await newOrder(1000);
    expect((await handleVnpayIpn(ipn(id, 1000, { vnp_TmnCode: "OTHER001" }))).RspCode).toBe("01");
    expect(earnCalls).toEqual([]);
  });

  it("paying a 0đ order skips VNPay: paid at once, nothing to earn", async () => {
    const id = await newOrder(0, { status: "pending", payment_provider: null, subtotal_minor: 50000, discount_minor: 50000 });
    const paid = await payOrder(id, member);
    expect(paid.redirectUrl).toBeNull();
    expect(paid.order.status).toBe("paid");
    expect(paid.order.paymentProvider).toBe("none");
    expect(paid.order.earn.state).toBe("skipped");
    expect(earnCalls).toEqual([]);
  });

  it("paying an order with an amount sends the customer to a signed VNPay URL, without paying it", async () => {
    const id = await newOrder(150000, { status: "pending", payment_provider: null });
    const started = await payOrder(id, member);
    expect(started.order.status).toBe("awaiting_payment");
    expect(started.order.paymentProvider).toBe("vnpay");
    const url = new URL(started.redirectUrl!);
    expect(url.origin + url.pathname).toBe("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html");
    const params = vnpParams(url.searchParams);
    expect(params.vnp_Amount).toBe("15000000");
    expect(params.vnp_TxnRef).toBe(toTxnRef(id));
    expect(verifySignature(params, SECRET)).toBe(true);
    expect(earnCalls).toEqual([]);
  });
});
