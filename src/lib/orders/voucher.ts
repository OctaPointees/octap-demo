import "server-only";

import type { PrepareVoucherUseResponse, VoucherOwnershipDto } from "@octap/sdk";

import { formatVnd } from "@/lib/money";
import { recordOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { assertNoRedemptionInFlight } from "@/lib/orders/redeem";
import { getOrderView, holdOrderStock, loadOrder, OrderError, type OrderRow } from "@/lib/orders/service";
import type { OrderView } from "@/lib/orders/types";
import type { OrderVoucherQuote } from "@/lib/orders/voucher-types";
import { isPrepareAgain, isSerialCode, nextVoucherUseKey, voucherUseKey } from "@/lib/rewards/server";
import type { UseView } from "@/lib/rewards/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A voucher at checkout (OCT-399), in two steps so it is never spent on an order nobody pays:
 *
 * 1. The customer **selects** a voucher: the order is discounted at once (`voucher_state =
 *    'selected'`), nothing is signed, and it can still be removed.
 * 2. On **Pay**, the customer's device signs its use; once OctaP marks it used on Sui (REDEEMED),
 *    the store **confirms** it on the order (`'used'`) and only then takes the payment.
 *
 * Core's use request carries no order, so the store binds the voucher to the order itself: it only
 * confirms a voucher whose use was prepared for this order (an `octap_ops` row), and a unique index
 * lets a voucher be used on one order at most. A voucher comes before points and never discounts
 * the shipping fee.
 */

const num = (value: unknown): number | null => {
  const n = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * What `voucher` takes off `goodsMinor`, or why it can't be used. Amount off: the amount, at most
 * the goods. Percent off: rounded down, capped by the voucher's `maxDiscountVnd`. A
 * `minOrderVnd` in its terms is checked against the goods total.
 */
export function voucherDiscount(
  voucher: VoucherOwnershipDto["voucher"],
  goodsMinor: number,
): { ok: true; discountMinor: number } | { ok: false; reason: string } {
  const terms = (voucher?.terms ?? {}) as Record<string, unknown>;
  const minOrder = num(terms.minOrderVnd);
  if (minOrder !== null && goodsMinor < minOrder) {
    return { ok: false, reason: `For orders from ${formatVnd(minOrder)}.` };
  }
  const value = num(voucher?.discountValue);
  let discount: number | null = null;
  if (voucher?.discountType === "FIXED_AMOUNT" && value !== null) {
    discount = Math.min(Math.round(value), goodsMinor);
  } else if (voucher?.discountType === "PERCENTAGE" && value !== null) {
    discount = Math.floor((goodsMinor * Math.min(value, 100)) / 100);
    const cap = num(terms.maxDiscountVnd);
    if (cap !== null) discount = Math.min(discount, cap);
  } else {
    return { ok: false, reason: "This voucher isn't money off an order." };
  }
  if (discount <= 0) return { ok: false, reason: "It takes nothing off this order." };
  return { ok: true, discountMinor: discount };
}

function closedReason(order: OrderRow): string | null {
  if (order.status !== "pending") return "A voucher can only be used before payment.";
  if (order.discount_minor > 0) return "Points are already applied; a voucher has to come first.";
  return null;
}

/** The customer's vouchers that are ready to use, and what each takes off this order. */
export async function getOrderVoucherQuote(orderId: string, memberId: string): Promise<OrderVoucherQuote> {
  const order = await loadOrder(orderId, memberId);
  if (order.voucher_state === "used") return { state: "applied", options: [] };
  if (order.voucher_state === "selected") return { state: "selected", options: [] };
  if (closedReason(order)) return { state: "closed", options: [] };

  const owned = await getOctapClient().listMemberVouchers(memberId);
  const options = owned
    .filter((o) => o.status === "AVAILABLE")
    .map((o) => {
      const result = voucherDiscount(o.voucher, order.subtotal_minor);
      return {
        ownershipId: o.id,
        serialCode: o.serialCode,
        title: o.voucher?.title ?? "Voucher",
        expiresAt: o.expiresAt ?? null,
        discountMinor: result.ok ? result.discountMinor : null,
        reason: result.ok ? null : result.reason,
      };
    })
    // the best discount first; the ones that can't be used last
    .sort((a, b) => (b.discountMinor ?? -1) - (a.discountMinor ?? -1));
  return { state: "open", options };
}

/** `{ serialCode }`: puts that voucher's discount on the order without using it yet. */
export async function selectOrderVoucher(orderId: string, memberId: string, body: unknown): Promise<OrderView> {
  const serialCode = (body as { serialCode?: unknown } | null)?.serialCode;
  if (!isSerialCode(serialCode)) throw new OrderError(400, "invalid_request", "Choose a voucher.");
  const order = await loadOrder(orderId, memberId);
  if (order.voucher_state) throw new OrderError(409, "voucher_applied", "This order already has a voucher. Remove it first.");
  const closed = closedReason(order);
  if (closed) throw new OrderError(409, "voucher_closed", closed);
  // a points approval still settling could change the total under the voucher
  await assertNoRedemptionInFlight(order);

  const voucher = (await getOctapClient().listMemberVouchers(memberId)).find((o) => o.serialCode === serialCode);
  if (!voucher || voucher.status !== "AVAILABLE") {
    throw new OrderError(404, "voucher_not_found", "You don't hold a voucher with that code that's ready to use.");
  }
  const check = voucherDiscount(voucher.voucher, order.subtotal_minor);
  if (!check.ok) throw new OrderError(409, "voucher_not_eligible", check.reason);

  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .update({
      voucher_ownership_id: voucher.id,
      voucher_title: voucher.voucher?.title ?? "Voucher",
      voucher_discount_minor: check.discountMinor,
      voucher_state: "selected",
      total_paid_minor: Math.max(0, order.subtotal_minor - check.discountMinor),
    })
    .eq("id", order.id)
    .eq("status", "pending")
    .eq("discount_minor", 0)
    .is("voucher_state", null)
    .select("id");
  if (error) throw new Error(`Could not select the voucher on order ${order.id}: ${error.message}`);
  if (!data || data.length === 0) throw new OrderError(409, "voucher_closed", "The order changed. Reload it and try again.");
  return getOrderView(order.id);
}

/**
 * Takes a selected voucher off the order; the total goes back up (points stay as they are). A
 * voucher whose use for this order already went through on chain is confirmed instead, since it
 * can't be given back.
 */
export async function removeOrderVoucher(orderId: string, memberId: string): Promise<OrderView> {
  const order = await loadOrder(orderId, memberId);
  if (order.voucher_state === "used") throw new OrderError(409, "voucher_used", "This voucher is already used on this order.");
  if (order.voucher_state !== "selected") return getOrderView(order.id);
  if (order.status !== "pending") throw new OrderError(409, "voucher_closed", "A voucher can only be changed before payment.");

  if (await usedForThisOrder(order)) {
    try {
      await confirmUsed(order);
      throw new OrderError(409, "voucher_used", "This voucher was already used on this order, so it stays on it.");
    } catch (error) {
      // it is already used on another order: this one simply drops it
      if (!(error instanceof OrderError && error.code === "voucher_used_elsewhere")) throw error;
    }
  }
  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .update({
      voucher_ownership_id: null,
      voucher_title: null,
      voucher_discount_minor: 0,
      voucher_state: null,
      total_paid_minor: Math.max(0, order.subtotal_minor - order.discount_minor),
    })
    .eq("id", order.id)
    .eq("status", "pending")
    .eq("voucher_state", "selected")
    .select("id");
  if (error) throw new Error(`Could not remove the voucher from order ${order.id}: ${error.message}`);
  if (!data || data.length === 0) throw new OrderError(409, "voucher_closed", "The order changed. Reload it and try again.");
  return getOrderView(order.id);
}

/**
 * On Pay: prepares the use of the order's selected voucher, the bytes the customer's device signs.
 * `use: null` when its use for this order already went through (a retry): confirm it next.
 */
export async function prepareOrderVoucher(orderId: string, memberId: string): Promise<{ use: UseView | null }> {
  const order = await loadOrder(orderId, memberId);
  if (order.voucher_state !== "selected" || !order.voucher_ownership_id) {
    throw new OrderError(409, "voucher_not_selected", "Choose a voucher first.");
  }
  if (order.status !== "pending") throw new OrderError(409, "voucher_closed", "A voucher can only be used before payment.");

  const client = getOctapClient();
  const voucher = (await client.listMemberVouchers(memberId)).find((o) => o.id === order.voucher_ownership_id);
  if (!voucher) throw new OrderError(404, "voucher_not_found", "You no longer hold this voucher. Remove it to pay.");
  if (voucher.status === "REDEEMED") {
    if (await usedForThisOrder(order)) return { use: null };
    throw new OrderError(409, "voucher_used_elsewhere", "This voucher was already used. Remove it to pay.");
  }
  if (voucher.status !== "AVAILABLE") {
    throw new OrderError(409, "voucher_unavailable", "This voucher can't be used anymore. Remove it to pay.");
  }
  // the goods are held before the voucher is spent, so a sold-out item never costs a voucher
  await holdOrderStock(order);

  const serialCode = voucher.serialCode;
  const prepare = (idempotencyKey: string) =>
    recordOp<PrepareVoucherUseResponse>(
      "voucher_use",
      idempotencyKey,
      { serialCode, idempotencyKey },
      () => client.prepareVoucherUse({ serialCode, idempotencyKey }),
      { memberId, orderId: order.id },
    );
  let key = await voucherUseKey(memberId, serialCode);
  let use: PrepareVoucherUseResponse;
  try {
    use = await prepare(key);
  } catch (error) {
    // the earlier attempt ended unsigned: Core only takes a new key for another try
    if (!isPrepareAgain(error)) throw error;
    key = nextVoucherUseKey(key);
    use = await prepare(key);
  }
  if (use.status === "REDEEMED") return { use: null };
  if (!use.digest || !use.transactionBytes) {
    throw new OrderError(409, "in_progress", "This voucher is still being confirmed. Try again in a moment.");
  }
  return {
    use: {
      ownershipId: use.voucherOwnershipId,
      serialCode: use.serialCode,
      title: use.voucherTitle,
      discountType: use.discountType ?? null,
      discountValue: use.discountValue ?? null,
      digest: use.digest,
      transactionBytes: use.transactionBytes,
    },
  };
}

/**
 * After signing: marks the order's voucher used once the chain says so. 409 `confirming` while it
 * doesn't yet (the browser asks again). Calling it again after that returns the order as it is.
 */
export async function confirmOrderVoucher(orderId: string, memberId: string): Promise<OrderView> {
  const order = await loadOrder(orderId, memberId);
  if (order.voucher_state === "used") return getOrderView(order.id);
  if (order.voucher_state !== "selected") throw new OrderError(409, "voucher_not_selected", "Choose a voucher first.");
  if (!(await usedForThisOrder(order))) {
    throw new OrderError(409, "confirming", "The voucher is still being confirmed on-chain. Try again in a moment.");
  }
  await confirmUsed(order);
  return getOrderView(order.id);
}

/**
 * Whether the order's selected voucher is used on chain through a use prepared for this order.
 * The second half keeps a voucher used for another order from being confirmed here.
 */
async function usedForThisOrder(order: OrderRow): Promise<boolean> {
  if (!order.voucher_ownership_id) return false;
  const { data: ops, error } = await getSupabaseAdmin()
    .from("octap_ops")
    .select("id")
    .eq("order_id", order.id)
    .eq("kind", "voucher_use")
    .eq("voucher_ownership_id", order.voucher_ownership_id)
    .limit(1);
  if (error) throw new Error(`Could not read the vouchers of order ${order.id}: ${error.message}`);
  if (!ops || ops.length === 0) return false;
  const voucher = (await getOctapClient().listMemberVouchers(order.member_id)).find(
    (o) => o.id === order.voucher_ownership_id,
  );
  return voucher?.status === "REDEEMED";
}

async function confirmUsed(order: OrderRow): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("orders")
    .update({ voucher_state: "used" })
    .eq("id", order.id)
    .eq("voucher_state", "selected");
  // 23505: the unique index, so this voucher is already used on another order
  if (error?.code === "23505") throw new OrderError(409, "voucher_used_elsewhere", "This voucher was used on another order.");
  if (error) throw new Error(`Could not confirm the voucher on order ${order.id}: ${error.message}`);
}

/**
 * Before paying: a selected voucher whose use for this order went through but was never confirmed
 * (the page closed in between) is confirmed now. Otherwise it stays selected and payment waits.
 */
export async function settleOrderVoucher(order: OrderRow): Promise<void> {
  if (order.voucher_state !== "selected" || order.status !== "pending") return;
  if (await usedForThisOrder(order)) await confirmUsed(order);
}
