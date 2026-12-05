import "server-only";

import type { VoucherOwnershipDto } from "@octap/sdk";

import { recordOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { assertNoRedemptionInFlight } from "@/lib/orders/redeem";
import {
  getOrderView,
  hasSelectedVouchers,
  holdOrderStock,
  loadOrder,
  OrderError,
  reloadOrder,
  type OrderRow,
  type OrderVoucherRow,
} from "@/lib/orders/service";
import type { OrderView } from "@/lib/orders/types";
import {
  MAX_ORDER_VOUCHERS,
  readVoucherTerms,
  stackDiscounts,
  stackedTotal,
  type VoucherTerms,
} from "@/lib/orders/voucher-stack";
import type { OrderVoucherQuote } from "@/lib/orders/voucher-types";
import { isPrepareAgain, isSerialCode, nextVoucherUseKey, voucherUseKey } from "@/lib/rewards/server";
import type { UseView } from "@/lib/rewards/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Vouchers at checkout (OCT-399), up to {@link MAX_ORDER_VOUCHERS} per order and one of each
 * voucher kind, in two steps so none is spent on an order nobody pays:
 *
 * 1. The customer **selects** vouchers: the order is discounted at once (`state = 'selected'` in
 *    `order_vouchers`), nothing is signed, and each can still be removed. How they stack is
 *    `@/lib/orders/voucher-stack`: amounts off first, then each percent of what is left.
 * 2. On **Pay**, the customer's device signs one use of all of them; the chain marks them used
 *    together or not at all. Once OctaP shows them REDEEMED, the store **confirms** them on the
 *    order (`'used'`) and only then takes the payment.
 *
 * The store binds the use to the order itself: it only confirms vouchers whose use was prepared
 * for this order (an `octap_ops` row, which also sends the order as `orderReference`), and a
 * unique index lets a voucher be used on one order at most. Vouchers come before points and never
 * discount the shipping fee.
 */

type Owned = VoucherOwnershipDto;

function closedReason(order: OrderRow): string | null {
  if (order.status !== "pending") return "Vouchers can only be used before payment.";
  if (order.discount_minor > 0) return "Points are already applied; vouchers have to come first.";
  return null;
}

const isUsed = (order: OrderRow) => order.order_vouchers.some((v) => v.state === "used");

/**
 * The terms a voucher on the order is priced from. One carried over from before stacking has
 * none stored: it keeps the amount it took off then.
 */
function termsOf(row: OrderVoucherRow): VoucherTerms {
  const value = Number(row.discount_value);
  if (row.discount_type && Number.isFinite(value) && value > 0) {
    return { discountType: row.discount_type, discountValue: value, maxDiscountMinor: row.max_discount_minor };
  }
  return { discountType: "FIXED_AMOUNT", discountValue: row.discount_minor, maxDiscountMinor: null };
}

/** The customer's vouchers that are ready to use, and what each would add to this order's discount. */
export async function getOrderVoucherQuote(orderId: string, memberId: string): Promise<OrderVoucherQuote> {
  const order = await loadOrder(orderId, memberId);
  const base = { count: order.order_vouchers.length, max: MAX_ORDER_VOUCHERS, options: [] };
  if (isUsed(order)) return { ...base, state: "applied" };
  if (closedReason(order)) return { ...base, state: "closed" };
  if (order.order_vouchers.length >= MAX_ORDER_VOUCHERS) return { ...base, state: "full" };

  const onOrder = new Set(order.order_vouchers.map((v) => v.ownership_id));
  const kinds = new Set(order.order_vouchers.map((v) => v.voucher_id).filter(Boolean));
  const current = order.order_vouchers.map(termsOf);
  const currentTotal = stackedTotal(order.subtotal_minor, current);

  const owned = await getOctapClient().listMemberVouchers(memberId);
  const options = owned
    .filter((o) => o.status === "AVAILABLE" && !onOrder.has(o.id))
    .map((o) => {
      const option = {
        ownershipId: o.id,
        serialCode: o.serialCode,
        title: o.voucher?.title ?? "Voucher",
        expiresAt: o.expiresAt ?? null,
      };
      const refusal = (reason: string) => ({ ...option, discountMinor: null, reason });
      if (kinds.has(o.voucherId)) return refusal("This voucher is already on the order.");
      const read = readVoucherTerms(o.voucher, order.subtotal_minor);
      if (!read.ok) return refusal(read.reason);
      const extra = stackedTotal(order.subtotal_minor, [...current, read.terms]) - currentTotal;
      if (extra <= 0) return refusal("The order's vouchers already cover the goods.");
      return { ...option, discountMinor: extra, reason: null };
    })
    // the biggest discount first; the ones that can't be added last
    .sort((a, b) => (b.discountMinor ?? -1) - (a.discountMinor ?? -1));
  return { ...base, state: "open", options };
}

/** `{ serialCode }`: adds that voucher's discount to the order without using it yet. */
export async function selectOrderVoucher(orderId: string, memberId: string, body: unknown): Promise<OrderView> {
  const serialCode = (body as { serialCode?: unknown } | null)?.serialCode;
  if (!isSerialCode(serialCode)) throw new OrderError(400, "invalid_request", "Choose a voucher.");
  const order = await loadOrder(orderId, memberId);
  if (isUsed(order)) throw new OrderError(409, "voucher_used", "This order's vouchers are already used.");
  const closed = closedReason(order);
  if (closed) throw new OrderError(409, "voucher_closed", closed);
  if (order.order_vouchers.length >= MAX_ORDER_VOUCHERS) {
    throw new OrderError(409, "voucher_limit", `An order takes ${MAX_ORDER_VOUCHERS} vouchers at most. Remove one first.`);
  }
  // a points approval still settling could change the total under the vouchers
  await assertNoRedemptionInFlight(order);

  const voucher = (await getOctapClient().listMemberVouchers(memberId)).find((o) => o.serialCode === serialCode);
  if (!voucher || voucher.status !== "AVAILABLE") {
    throw new OrderError(404, "voucher_not_found", "You don't hold a voucher with that code that's ready to use.");
  }
  if (order.order_vouchers.some((v) => v.ownership_id === voucher.id)) return getOrderView(order.id);
  if (order.order_vouchers.some((v) => v.voucher_id === voucher.voucherId)) {
    throw new OrderError(409, "voucher_same_kind", "This voucher is already on the order: one of each per order.");
  }
  const read = readVoucherTerms(voucher.voucher, order.subtotal_minor);
  if (!read.ok) throw new OrderError(409, "voucher_not_eligible", read.reason);
  const stacked = stackDiscounts(order.subtotal_minor, [...order.order_vouchers.map(termsOf), read.terms]);
  if (stacked[stacked.length - 1] <= 0) {
    throw new OrderError(409, "voucher_not_eligible", "The order's vouchers already cover the goods.");
  }

  const taken = new Set(order.order_vouchers.map((v) => v.position));
  const position = [1, 2, 3].find((p) => !taken.has(p))!;
  const db = getSupabaseAdmin();
  const { error } = await db.from("order_vouchers").insert({
    order_id: order.id,
    ownership_id: voucher.id,
    voucher_id: voucher.voucherId,
    serial_code: voucher.serialCode,
    title: voucher.voucher?.title ?? "Voucher",
    discount_type: read.terms.discountType,
    discount_value: read.terms.discountValue,
    max_discount_minor: read.terms.maxDiscountMinor,
    state: "selected",
    position,
  });
  // 23505: another tab added a voucher at the same time, or the same one
  if (error?.code === "23505") throw new OrderError(409, "voucher_closed", "The order changed. Reload it and try again.");
  if (error) throw new Error(`Could not add the voucher to order ${order.id}: ${error.message}`);

  if (!(await repriceOrder(order.id))) {
    // the order moved on (points applied, or payment started) in between: take it back off
    await db.from("order_vouchers").delete().eq("order_id", order.id).eq("ownership_id", voucher.id).eq("state", "selected");
    throw new OrderError(409, "voucher_closed", "The order changed. Reload it and try again.");
  }
  return getOrderView(order.id);
}

/**
 * `{ ownershipId }`: takes a selected voucher off the order; the others are priced again and the
 * total goes back up (points stay as they are). Vouchers whose use for this order already went
 * through on chain are confirmed instead, since they can't be given back.
 */
export async function removeOrderVoucher(orderId: string, memberId: string, body: unknown): Promise<OrderView> {
  const ownershipId = (body as { ownershipId?: unknown } | null)?.ownershipId;
  if (typeof ownershipId !== "string" || ownershipId.length === 0) {
    throw new OrderError(400, "invalid_request", "Choose a voucher to remove.");
  }
  const order = await loadOrder(orderId, memberId);
  const row = order.order_vouchers.find((v) => v.ownership_id === ownershipId);
  if (!row) return getOrderView(order.id);
  if (row.state === "used") throw new OrderError(409, "voucher_used", "This voucher is already used on this order.");
  if (order.status !== "pending") throw new OrderError(409, "voucher_closed", "Vouchers can only be changed before payment.");

  if (await allUsedForThisOrder(order)) {
    try {
      await confirmUsed(order);
      throw new OrderError(409, "voucher_used", "These vouchers were already used on this order, so they stay on it.");
    } catch (error) {
      // they are already used on another order: this one simply drops the voucher
      if (!(error instanceof OrderError && error.code === "voucher_used_elsewhere")) throw error;
    }
  }
  const { data, error } = await getSupabaseAdmin()
    .from("order_vouchers")
    .delete()
    .eq("order_id", order.id)
    .eq("ownership_id", ownershipId)
    .eq("state", "selected")
    .select("ownership_id");
  if (error) throw new Error(`Could not remove the voucher from order ${order.id}: ${error.message}`);
  if (!data || data.length === 0) throw new OrderError(409, "voucher_closed", "The order changed. Reload it and try again.");
  if (!(await repriceOrder(order.id))) {
    throw new OrderError(409, "voucher_closed", "The order changed. Reload it and try again.");
  }
  return getOrderView(order.id);
}

/**
 * Prices the order's vouchers together again and puts the result on the order. False when the
 * order is no longer pending, so its total can't change.
 */
async function repriceOrder(orderId: string): Promise<boolean> {
  const order = await reloadOrder(orderId);
  if (order.status !== "pending") return false;
  const db = getSupabaseAdmin();
  const discounts = stackDiscounts(order.subtotal_minor, order.order_vouchers.map(termsOf));
  for (const [i, row] of order.order_vouchers.entries()) {
    if (row.discount_minor === discounts[i]) continue;
    const { error } = await db
      .from("order_vouchers")
      .update({ discount_minor: discounts[i] })
      .eq("order_id", order.id)
      .eq("ownership_id", row.ownership_id)
      .eq("state", "selected");
    if (error) throw new Error(`Could not price the vouchers of order ${order.id}: ${error.message}`);
  }
  const voucherDiscount = discounts.reduce((sum, d) => sum + d, 0);
  const { data, error } = await db
    .from("orders")
    .update({
      voucher_discount_minor: voucherDiscount,
      total_paid_minor: Math.max(0, order.subtotal_minor - voucherDiscount - order.discount_minor),
    })
    .eq("id", order.id)
    .eq("status", "pending")
    .eq("discount_minor", order.discount_minor)
    .select("id");
  if (error) throw new Error(`Could not update the total of order ${order.id}: ${error.message}`);
  return Boolean(data && data.length > 0);
}

/**
 * On Pay: prepares one use of all the order's selected vouchers, the bytes the customer's device
 * signs once. `use: null` when that use already went through (a retry): confirm it next.
 */
export async function prepareOrderVoucher(orderId: string, memberId: string): Promise<{ use: UseView | null }> {
  const order = await loadOrder(orderId, memberId);
  const selected = order.order_vouchers.filter((v) => v.state === "selected");
  if (selected.length === 0) throw new OrderError(409, "voucher_not_selected", "Choose a voucher first.");
  if (order.status !== "pending") throw new OrderError(409, "voucher_closed", "Vouchers can only be used before payment.");

  const client = getOctapClient();
  const owned = await client.listMemberVouchers(memberId);
  const held: Owned[] = selected.map((row) => {
    const voucher = owned.find((o) => o.id === row.ownership_id);
    if (!voucher) throw new OrderError(404, "voucher_not_found", `You no longer hold “${row.title}”. Remove it to pay.`);
    return voucher;
  });
  if (held.every((v) => v.status === "REDEEMED") && (await allUsedForThisOrder(order, owned))) return { use: null };
  for (const [i, voucher] of held.entries()) {
    if (voucher.status === "REDEEMED") {
      throw new OrderError(409, "voucher_used_elsewhere", `“${selected[i].title}” was already used. Remove it to pay.`);
    }
    if (voucher.status !== "AVAILABLE") {
      throw new OrderError(409, "voucher_unavailable", `“${selected[i].title}” can't be used anymore. Remove it to pay.`);
    }
  }
  // the goods are held before the vouchers are spent, so a sold-out item never costs a voucher
  await holdOrderStock(order);

  const serialCodes = held.map((v) => v.serialCode);
  const orderReference = order.id;
  const prepare = (idempotencyKey: string) =>
    recordOp(
      "voucher_use",
      idempotencyKey,
      { serialCodes, idempotencyKey, orderReference },
      () => client.prepareVoucherUse({ serialCodes, idempotencyKey, orderReference }),
      { memberId, orderId: order.id },
    );
  let key = await voucherUseKey(memberId, order.id, serialCodes);
  let use: Awaited<ReturnType<typeof prepare>>;
  try {
    use = await prepare(key);
  } catch (error) {
    // the earlier attempt ended unsigned: Core only takes a new key for another try
    if (!isPrepareAgain(error)) throw error;
    key = nextVoucherUseKey(key);
    use = await prepare(key);
  }
  if (use.vouchers.every((v) => v.status === "REDEEMED")) return { use: null };
  if (!use.digest || !use.transactionBytes) {
    throw new OrderError(409, "in_progress", "These vouchers are still being confirmed. Try again in a moment.");
  }
  return {
    use: {
      vouchers: use.vouchers.map((v) => ({ ownershipId: v.voucherOwnershipId, serialCode: v.serialCode, title: v.voucherTitle })),
      digest: use.digest,
      transactionBytes: use.transactionBytes,
    },
  };
}

/**
 * After signing: marks the order's vouchers used once the chain says so. 409 `confirming` while it
 * doesn't yet (the browser asks again). Calling it again after that returns the order as it is.
 */
export async function confirmOrderVoucher(orderId: string, memberId: string): Promise<OrderView> {
  const order = await loadOrder(orderId, memberId);
  if (!hasSelectedVouchers(order)) {
    if (isUsed(order)) return getOrderView(order.id);
    throw new OrderError(409, "voucher_not_selected", "Choose a voucher first.");
  }
  if (!(await allUsedForThisOrder(order))) {
    throw new OrderError(409, "confirming", "The vouchers are still being confirmed on-chain. Try again in a moment.");
  }
  await confirmUsed(order);
  return getOrderView(order.id);
}

/**
 * Whether every selected voucher of the order is used on chain through a use prepared for this
 * order. The second half keeps a voucher used for another order from being confirmed here.
 */
async function allUsedForThisOrder(order: OrderRow, owned?: Owned[]): Promise<boolean> {
  const selected = order.order_vouchers.filter((v) => v.state === "selected");
  if (selected.length === 0) return false;
  const { data: ops, error } = await getSupabaseAdmin()
    .from("octap_ops")
    .select("request, voucher_ownership_id")
    .eq("order_id", order.id)
    .eq("kind", "voucher_use");
  if (error) throw new Error(`Could not read the vouchers of order ${order.id}: ${error.message}`);
  if (!ops || ops.length === 0) return false;

  const preparedSerials = new Set<string>();
  const preparedOwnerships = new Set<string>();
  for (const op of ops as { request: unknown; voucher_ownership_id: string | null }[]) {
    const req = (op.request ?? {}) as { serialCodes?: unknown; serialCode?: unknown };
    if (Array.isArray(req.serialCodes)) for (const s of req.serialCodes) if (typeof s === "string") preparedSerials.add(s);
    if (typeof req.serialCode === "string") preparedSerials.add(req.serialCode);
    if (op.voucher_ownership_id) preparedOwnerships.add(op.voucher_ownership_id);
  }
  const vouchers = owned ?? (await getOctapClient().listMemberVouchers(order.member_id));
  return selected.every((row) => {
    const voucher = vouchers.find((o) => o.id === row.ownership_id);
    if (voucher?.status !== "REDEEMED") return false;
    return preparedSerials.has(voucher.serialCode) || preparedOwnerships.has(row.ownership_id);
  });
}

/** Marks all the order's selected vouchers used, in one statement: all of them or none. */
async function confirmUsed(order: OrderRow): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("order_vouchers")
    .update({ state: "used" })
    .eq("order_id", order.id)
    .eq("state", "selected");
  // 23505: the unique index, so one of them is already used on another order
  if (error?.code === "23505") throw new OrderError(409, "voucher_used_elsewhere", "A voucher was used on another order.");
  if (error) throw new Error(`Could not confirm the vouchers on order ${order.id}: ${error.message}`);
}

/**
 * Before paying: selected vouchers whose use for this order went through but was never confirmed
 * (the page closed in between) are confirmed now. Otherwise they stay selected and payment waits.
 */
export async function settleOrderVoucher(order: OrderRow): Promise<void> {
  if (!hasSelectedVouchers(order) || order.status !== "pending") return;
  if (await allUsedForThisOrder(order)) await confirmUsed(order);
}
