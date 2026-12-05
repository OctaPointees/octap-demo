import { randomUUID } from "node:crypto";

import { OctaApiError, OctaNetworkError } from "@octap/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * OCT-399's acceptance against the local Supabase (`.env.local`): the last unit can't be sold
 * twice, points are earned on the goods only (never the shipping fee), and a customer lists only
 * their own orders. OctaP is a fake client that records each earn. Every row is created under
 * random ids and deleted afterwards: the local database is shared, so it is never reset.
 */

const earns: { idempotencyKey: string; purchaseAmount: number }[] = [];
/** What `listMemberVouchers` answers; each test sets it. */
const vouchers: unknown[] = [];
const reversals: { transactionId: string; idempotencyKey: string }[] = [];
const voucherUses: string[] = [];
/** Each `reissueVoucher` call, and what a voucher's reissue answers instead of a new voucher. */
const reissues: { ownershipId: string; idempotencyKey: string }[] = [];
const reissueErrors = new Map<string, Error>();
vi.mock("@/lib/octap/server", () => ({
  isOctapConfigured: () => true,
  getOctapClient: () => ({
    async earnPoints(req: { idempotencyKey: string; purchaseAmount: number }) {
      earns.push({ idempotencyKey: req.idempotencyKey, purchaseAmount: req.purchaseAmount });
      return {
        transactionId: `tx-${req.idempotencyKey}`,
        status: "PENDING",
        estimatedPoints: Math.floor(req.purchaseAmount / 100),
        pointsEarned: null,
      };
    },
    async listTransactions() {
      return { items: [], nextCursor: null };
    },
    async listMemberVouchers() {
      return vouchers;
    },
    async reverseTransaction(req: { transactionId: string; idempotencyKey: string }) {
      reversals.push({ transactionId: req.transactionId, idempotencyKey: req.idempotencyKey });
      return { transactionId: `rev-${req.idempotencyKey}`, status: "PENDING" };
    },
    async reissueVoucher(ownershipId: string, req: { idempotencyKey: string; reason: string }) {
      reissues.push({ ownershipId, idempotencyKey: req.idempotencyKey });
      const refusal = reissueErrors.get(ownershipId);
      if (refusal) throw refusal;
      return { voucherOwnershipId: `new-${ownershipId}`, serialCode: `NEW-${ownershipId}`, status: "RESERVED" };
    },
    async prepareVoucherUse(req: { serialCodes: string[]; idempotencyKey: string; orderReference?: string }) {
      voucherUses.push(...req.serialCodes);
      return {
        vouchers: req.serialCodes.map((serialCode) => ({
          voucherOwnershipId: serialCode.replace("TEST-", ""),
          voucherId: "x",
          serialCode,
          voucherTitle: "x",
          status: "AVAILABLE",
        })),
        digest: "d",
        transactionBytes: "b",
        orderReference: req.orderReference ?? null,
      };
    },
  }),
}));

function usedVoucher(id: string, status: "AVAILABLE" | "REDEEMED", value = "20000") {
  return {
    id,
    voucherId: `kind-${id}`,
    serialCode: `TEST-${id}`,
    status,
    voucher: { title: "Giảm 20.000đ", discountType: "FIXED_AMOUNT", discountValue: value, terms: {} },
  };
}

const hasDb = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const SHIPPING = { recipientName: "Nguyễn Văn A", phone: "0912 345 678", address: "12 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội" };

describe.skipIf(!hasDb)("storefront orders (local Supabase)", () => {
  const member = randomUUID();
  const other = randomUUID();
  const tag = randomUUID().slice(0, 8);
  const productId = `test-${tag}`;
  const variantId = `test-${tag}-m`;
  let db: SupabaseClient;
  let service: typeof import("@/lib/orders/service");

  beforeAll(async () => {
    db = (await import("@/lib/supabase/server")).getSupabaseAdmin();
    service = await import("@/lib/orders/service");
    process.env.PAYMENT_PROVIDER = "mock";
    const { error } = await db.from("products").insert({
      id: productId,
      slug: productId,
      category: "tops",
      name: "Áo thử",
      price_minor: 200_000,
      image_url: "/products/basic-tee.svg",
    });
    if (error) throw new Error(error.message);
  });
  beforeEach(async () => {
    earns.length = 0;
    vouchers.length = 0;
    reversals.length = 0;
    voucherUses.length = 0;
    reissues.length = 0;
    reissueErrors.clear();
    // earlier tests' orders still point at the variant, so it is reset in place, not recreated
    const { error } = await db
      .from("product_variants")
      .upsert({ id: variantId, product_id: productId, size: "M", color: "Đen", stock: 1 });
    if (error) throw new Error(error.message);
  });
  afterAll(async () => {
    for (const m of [member, other]) {
      await db.from("octap_ops").delete().eq("member_id", m);
      await db.from("orders").delete().eq("member_id", m);
    }
    await db.from("products").delete().eq("id", productId);
  });

  const stock = async () =>
    (await db.from("product_variants").select("stock").eq("id", variantId).single<{ stock: number }>()).data!.stock;
  const place = (memberId = member, qty = 1) =>
    service.createOrder(memberId, { items: [{ variantId, qty }], shipping: SHIPPING });

  it("prices the order on the server and adds the flat shipping fee", async () => {
    const order = await place();
    expect(order).toMatchObject({
      status: "pending",
      subtotalMinor: 200_000,
      totalPaidMinor: 200_000,
      shippingMinor: 30_000,
      chargeMinor: 230_000,
      shipping: { recipientName: "Nguyễn Văn A", phone: "0912345678", address: SHIPPING.address },
    });
    expect(order.items).toEqual([expect.objectContaining({ variantId, size: "M", color: "Đen", qty: 1 })]);
    // placing an order checks the stock but doesn't take it: that happens when paying
    expect(await stock()).toBe(1);
  });

  it("refuses a bad phone number and more than the stock, before anything is written", async () => {
    await expect(
      service.createOrder(member, { items: [{ variantId, qty: 1 }], shipping: { ...SHIPPING, phone: "12345" } }),
    ).rejects.toMatchObject({ status: 400, code: "invalid_phone" });
    await expect(place(member, 2)).rejects.toMatchObject({ status: 409, code: "out_of_stock" });
  });

  it("sells the last unit once when two customers pay at the same time", async () => {
    const [a, b] = await Promise.all([place(member), place(other)]);
    const results = await Promise.allSettled([
      db.rpc("start_payment", { p_order_id: a.id, p_provider: "mock" }),
      db.rpc("start_payment", { p_order_id: b.id, p_provider: "mock" }),
    ]);
    const outcomes = results.map((r) => (r.status === "fulfilled" ? (r.value.error?.message ?? r.value.data) : "rejected"));
    expect(outcomes.sort()).toEqual(["awaiting_payment", "out_of_stock"]);
    expect(await stock()).toBe(0);
  });

  it("gives the stock back once, however often it is released", async () => {
    const order = await place();
    await db.rpc("start_payment", { p_order_id: order.id, p_provider: "mock" });
    expect(await stock()).toBe(0);
    await service.releaseOrderStock(order.id);
    await service.releaseOrderStock(order.id);
    expect(await stock()).toBe(1);
  });

  it("earns points on the goods only, never on the shipping fee", async () => {
    const order = await place();
    const { order: paid } = await service.payOrder(order.id, member);
    expect(paid.status).toBe("paid");
    expect(paid.chargeMinor).toBe(230_000);
    expect(earns).toEqual([{ idempotencyKey: `earn-${order.id}`, purchaseAmount: 200_000 }]);
  });

  it("names the sold-out item when paying finds no stock left", async () => {
    const order = await place();
    await db.from("product_variants").update({ stock: 0 }).eq("id", variantId);
    await expect(service.payOrder(order.id, member)).rejects.toMatchObject({ status: 409, code: "out_of_stock" });
    const { data } = await db.from("orders").select("status").eq("id", order.id).single<{ status: string }>();
    expect(data!.status).toBe("pending");
  });

  it("lists only the customer's own orders, newest first", async () => {
    const first = await place(member);
    const mine2 = await place(member);
    await place(other);
    const list = await service.listOrdersForMember(member);
    const ids = list.map((o) => o.id);
    expect(ids.indexOf(mine2.id)).toBeLessThan(ids.indexOf(first.id));
    const { data: others } = await db.from("orders").select("id").eq("member_id", other);
    for (const o of others ?? []) expect(ids).not.toContain(o.id);
    expect(list.find((o) => o.id === first.id)).toMatchObject({ chargeMinor: 230_000, itemCount: 1, firstItemName: "Áo thử" });
  });
  /** The use the store prepared for `orderId` (what `prepareOrderVoucher` records). */
  const preparedUse = (orderId: string, ownership: string) =>
    db.from("octap_ops").insert({
      order_id: orderId,
      member_id: member,
      kind: "voucher_use",
      idempotency_key: `use-test-${orderId}`,
      voucher_ownership_id: ownership,
      status: "PENDING",
      request: {},
    });

  it("discounts on selection without using the voucher, and can take it off again", async () => {
    const order = await place();
    const ownership = randomUUID();
    vouchers.push(usedVoucher(ownership, "AVAILABLE"));
    const voucher = await import("@/lib/orders/voucher");
    const selected = await voucher.selectOrderVoucher(order.id, member, { serialCode: `TEST-${ownership}` });
    expect(selected).toMatchObject({
      vouchers: [{ ownershipId: ownership, discountMinor: 20_000, state: "selected" }],
      totalPaidMinor: 180_000,
      chargeMinor: 210_000,
    });
    // not used on chain yet: payment waits for it
    await expect(service.payOrder(order.id, member)).rejects.toMatchObject({ status: 409, code: "voucher_unsigned" });
    expect(await stock()).toBe(1);
    const removed = await voucher.removeOrderVoucher(order.id, member, { ownershipId: ownership });
    expect(removed).toMatchObject({ vouchers: [], totalPaidMinor: 200_000, chargeMinor: 230_000 });
  });

  it("stacks up to 3 vouchers, one of each kind: amounts off first, then each percent of what is left", async () => {
    const order = await place();
    const [pct, twenty, thirty, ten, twin] = Array.from({ length: 5 }, () => randomUUID());
    vouchers.push(
      { ...usedVoucher(pct, "AVAILABLE"), voucher: { title: "10%", discountType: "PERCENTAGE", discountValue: "10", terms: {} } },
      usedVoucher(twenty, "AVAILABLE", "20000"),
      usedVoucher(thirty, "AVAILABLE", "30000"),
      usedVoucher(ten, "AVAILABLE", "10000"),
      { ...usedVoucher(twin, "AVAILABLE"), voucherId: `kind-${twenty}` },
    );
    const voucher = await import("@/lib/orders/voucher");
    const select = (id: string) => voucher.selectOrderVoucher(order.id, member, { serialCode: `TEST-${id}` });

    expect(await select(pct)).toMatchObject({ vouchers: [{ ownershipId: pct, discountMinor: 20_000 }], totalPaidMinor: 180_000 });
    // 20.000 ₫ off first, then 10% of the 180.000 ₫ left
    expect(await select(twenty)).toMatchObject({
      vouchers: [
        { ownershipId: pct, discountMinor: 18_000 },
        { ownershipId: twenty, discountMinor: 20_000 },
      ],
      voucherDiscountMinor: 38_000,
      totalPaidMinor: 162_000,
    });

    const quote = await voucher.getOrderVoucherQuote(order.id, member);
    expect(quote).toMatchObject({ state: "open", count: 2, max: 3 });
    expect(quote.options.find((o) => o.ownershipId === twin)).toMatchObject({ discountMinor: null });
    // 50.000 ₫ off, then 10% of 150.000 ₫: 27.000 ₫ more than now
    expect(quote.options.find((o) => o.ownershipId === thirty)).toMatchObject({ discountMinor: 27_000 });

    await expect(select(twin)).rejects.toMatchObject({ code: "voucher_same_kind" });
    expect(await select(thirty)).toMatchObject({ totalPaidMinor: 135_000 });
    await expect(select(ten)).rejects.toMatchObject({ code: "voucher_limit" });
    expect(await voucher.getOrderVoucherQuote(order.id, member)).toMatchObject({ state: "full", count: 3 });

    // taking one off prices the others again
    expect(await voucher.removeOrderVoucher(order.id, member, { ownershipId: twenty })).toMatchObject({
      vouchers: [
        { ownershipId: pct, discountMinor: 17_000 },
        { ownershipId: thirty, discountMinor: 30_000 },
      ],
      totalPaidMinor: 153_000,
    });

    // one signature for all of them
    const { use } = await voucher.prepareOrderVoucher(order.id, member);
    expect(voucherUses).toEqual([`TEST-${pct}`, `TEST-${thirty}`]);
    expect(use?.vouchers.map((v) => v.ownershipId)).toEqual([pct, thirty]);
  });

  it("confirms the voucher only once used on chain for this order, then earns on the discounted goods", async () => {
    const order = await place();
    const ownership = randomUUID();
    vouchers.push(usedVoucher(ownership, "AVAILABLE"));
    const voucher = await import("@/lib/orders/voucher");
    await voucher.selectOrderVoucher(order.id, member, { serialCode: `TEST-${ownership}` });
    await preparedUse(order.id, ownership);
    // signed but not yet marked used on chain: the browser asks again
    await expect(voucher.confirmOrderVoucher(order.id, member)).rejects.toMatchObject({ status: 409, code: "confirming" });
    vouchers[0] = usedVoucher(ownership, "REDEEMED");
    expect(await voucher.confirmOrderVoucher(order.id, member)).toMatchObject({ vouchers: [{ state: "used" }] });
    // confirming again is a no-op, and a used voucher can't be removed
    await voucher.confirmOrderVoucher(order.id, member);
    await expect(voucher.removeOrderVoucher(order.id, member, { ownershipId: ownership })).rejects.toMatchObject({
      code: "voucher_used",
    });
    const { order: paid } = await service.payOrder(order.id, member);
    expect(paid.chargeMinor).toBe(210_000);
    expect(earns).toEqual([{ idempotencyKey: `earn-${order.id}`, purchaseAmount: 180_000 }]);
  });

  it("never confirms a voucher whose use was prepared for another order", async () => {
    const [a, b] = await Promise.all([place(member), place(member)]);
    const ownership = randomUUID();
    vouchers.push(usedVoucher(ownership, "AVAILABLE"));
    const voucher = await import("@/lib/orders/voucher");
    // two unpaid orders may both have it selected
    await voucher.selectOrderVoucher(a.id, member, { serialCode: `TEST-${ownership}` });
    await voucher.selectOrderVoucher(b.id, member, { serialCode: `TEST-${ownership}` });
    await preparedUse(a.id, ownership);
    vouchers[0] = usedVoucher(ownership, "REDEEMED");
    await voucher.confirmOrderVoucher(a.id, member);
    await expect(voucher.confirmOrderVoucher(b.id, member)).rejects.toMatchObject({ code: "confirming" });
    await expect(service.payOrder(b.id, member)).rejects.toMatchObject({ code: "voucher_unsigned" });
    // and even with a use recorded for b, the unique index keeps it on one order
    await preparedUse(b.id, ownership);
    await expect(voucher.confirmOrderVoucher(b.id, member)).rejects.toMatchObject({ code: "voucher_used_elsewhere" });
    // b can drop it and pay full price
    expect(await voucher.removeOrderVoucher(b.id, member, { ownershipId: ownership })).toMatchObject({
      vouchers: [],
      totalPaidMinor: 200_000,
    });
  });

  it("confirms a voucher used for the order but never confirmed, when paying", async () => {
    const order = await place();
    const ownership = randomUUID();
    vouchers.push(usedVoucher(ownership, "AVAILABLE"));
    const voucher = await import("@/lib/orders/voucher");
    await voucher.selectOrderVoucher(order.id, member, { serialCode: `TEST-${ownership}` });
    // the page closed after signing: only the use recorded for this order remains
    await preparedUse(order.id, ownership);
    vouchers[0] = usedVoucher(ownership, "REDEEMED");
    const { order: paid } = await service.payOrder(order.id, member);
    expect(paid).toMatchObject({ status: "paid", totalPaidMinor: 180_000, vouchers: [{ state: "used" }] });
  });
  /** An order whose points were spent at checkout: what finalizeRedemption leaves behind. */
  async function withPointsSpent(orderId: string, points: number) {
    await db.from("octap_ops").insert({
      order_id: orderId,
      member_id: member,
      kind: "redeem_reserve",
      idempotency_key: `redeem-${orderId}-1`,
      transaction_id: `spend-${orderId}`,
      status: "CONFIRMED",
      request: { pointsAmount: points, discountAmount: points },
    });
    await db
      .from("orders")
      .update({ points_redeemed: points, discount_minor: points, total_paid_minor: 200_000 - points })
      .eq("id", orderId);
  }

  it("gives the points back when an item sold out at Pay, once however often Pay is pressed", async () => {
    const order = await place();
    await withPointsSpent(order.id, 50_000);
    await db.from("product_variants").update({ stock: 0 }).eq("id", variantId);
    const first = service.payOrder(order.id, member);
    await expect(first).rejects.toMatchObject({ status: 409, code: "out_of_stock" });
    await expect(first).rejects.toThrow(/points you used on it are back/);
    expect(reversals).toEqual([{ transactionId: `spend-${order.id}`, idempotencyKey: `refund-redeem-${order.id}` }]);
    const { data } = await db.from("orders").select("status, discount_minor, total_paid_minor").eq("id", order.id).single();
    expect(data).toMatchObject({ status: "pending", discount_minor: 0, total_paid_minor: 200_000 });
    // pressing Pay again finds no points left on the order and reverses nothing new
    await expect(service.payOrder(order.id, member)).rejects.toMatchObject({ code: "out_of_stock" });
    expect(reversals).toHaveLength(1);
  });

  it("holds the stock before the voucher is used, so a sold-out item never costs a voucher", async () => {
    const order = await place();
    const ownership = randomUUID();
    vouchers.push(usedVoucher(ownership, "AVAILABLE"));
    const voucher = await import("@/lib/orders/voucher");
    await voucher.selectOrderVoucher(order.id, member, { serialCode: `TEST-${ownership}` });
    await db.from("product_variants").update({ stock: 0 }).eq("id", variantId);
    await expect(voucher.prepareOrderVoucher(order.id, member)).rejects.toMatchObject({ code: "out_of_stock" });
    expect(voucherUses).toEqual([]);
  });

  it("takes the stock once: a hold from the voucher step is kept by the payment", async () => {
    const order = await place();
    const ownership = randomUUID();
    vouchers.push(usedVoucher(ownership, "AVAILABLE"));
    const voucher = await import("@/lib/orders/voucher");
    await voucher.selectOrderVoucher(order.id, member, { serialCode: `TEST-${ownership}` });
    await voucher.prepareOrderVoucher(order.id, member);
    expect(await stock()).toBe(0);
    // the voucher went through on chain for this order; paying confirms it and keeps the hold
    vouchers[0] = usedVoucher(ownership, "REDEEMED");
    await db.from("octap_ops").update({ voucher_ownership_id: ownership }).eq("order_id", order.id).eq("kind", "voucher_use");
    const { order: paid } = await service.payOrder(order.id, member);
    expect(paid.status).toBe("paid");
    expect(await stock()).toBe(0);
  });

  it("gives a refunded order's used vouchers back once, and goes on when one can't be", async () => {
    const order = await place();
    const [kept, expiring, flaky] = [randomUUID(), randomUUID(), randomUUID()];
    await db.from("order_vouchers").insert(
      [kept, expiring, flaky].map((ownership_id, i) => ({
        order_id: order.id,
        ownership_id,
        voucher_id: `kind-${ownership_id}`,
        title: `Voucher ${i + 1}`,
        discount_minor: 10_000,
        state: "used",
        position: i + 1,
      })),
    );
    reissueErrors.set(expiring, new OctaApiError(400, "Bad Request", {}, "The voucher expires in under 24 hours"));
    reissueErrors.set(flaky, new OctaNetworkError(new Error("socket hang up")));
    const { returnOrderVouchers } = await import("@/lib/orders/voucher-return");

    // an unknown outcome stops the refund
    expect((await returnOrderVouchers(order.id, member))?.status).toBe(502);
    // pressing Refund again only retries that one, under the same key
    reissueErrors.delete(flaky);
    expect(await returnOrderVouchers(order.id, member)).toBeNull();
    expect(reissues.map((r) => r.ownershipId)).toEqual([kept, expiring, flaky, flaky]);
    expect(reissues[3].idempotencyKey).toBe(reissues[2].idempotencyKey);

    const view = await service.getOrderView(order.id);
    expect(view.vouchers).toMatchObject([
      { ownershipId: kept, returnState: "returned" },
      { ownershipId: expiring, returnState: "not_returned", returnNote: "The voucher expires in under 24 hours" },
      { ownershipId: flaky, returnState: "returned" },
    ]);
    // nothing is left to give back
    expect(await returnOrderVouchers(order.id, member)).toBeNull();
    expect(reissues).toHaveLength(4);
  });

  it("releases holds nobody paid: 15 minutes pending, 30 minutes at the provider", async () => {
    const [pending, atProvider, recent] = await Promise.all([place(), place(other), place()]);
    await db.from("product_variants").update({ stock: 3 }).eq("id", variantId);
    for (const o of [pending, atProvider, recent]) await db.rpc("hold_order_stock", { p_order_id: o.id });
    expect(await stock()).toBe(0);
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    await db.from("orders").update({ stock_reserved_at: ago(16) }).eq("id", pending.id);
    await db.from("orders").update({ status: "awaiting_payment", stock_reserved_at: ago(31) }).eq("id", atProvider.id);
    await db.from("orders").update({ stock_reserved_at: ago(5) }).eq("id", recent.id);
    const { releaseStaleHolds } = await import("@/lib/orders/holds");
    await releaseStaleHolds();
    expect(await stock()).toBe(2);
    const { data } = await db.from("orders").select("id, status, stock_reserved_at").in("id", [pending.id, atProvider.id, recent.id]);
    const byId = new Map((data ?? []).map((o) => [o.id, o]));
    expect(byId.get(pending.id)).toMatchObject({ status: "pending", stock_reserved_at: null });
    expect(byId.get(atProvider.id)).toMatchObject({ status: "payment_failed", stock_reserved_at: null });
    expect(byId.get(recent.id)?.stock_reserved_at).not.toBeNull();
  });
  it("restarts a hold's clock when Pay holds again, so a customer back to sign keeps the goods", async () => {
    const order = await place();
    await db.rpc("hold_order_stock", { p_order_id: order.id });
    const ago = new Date(Date.now() - 14 * 60_000).toISOString();
    await db.from("orders").update({ stock_reserved_at: ago }).eq("id", order.id);
    await db.rpc("hold_order_stock", { p_order_id: order.id });
    const { data } = await db.from("orders").select("stock_reserved_at").eq("id", order.id).single<{ stock_reserved_at: string }>();
    expect(Date.parse(data!.stock_reserved_at)).toBeGreaterThan(Date.now() - 60_000);
    // still taken once
    expect(await stock()).toBe(0);
  });
});
