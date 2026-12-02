import "server-only";

import type { PrepareVoucherUseResponse, VoucherOwnershipDto } from "@octap/sdk";

import { formatVnd } from "@/lib/money";
import { recordOp } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { assertNoRedemptionInFlight } from "@/lib/orders/redeem";
import { getOrderView, loadOrder, OrderError, type OrderRow } from "@/lib/orders/service";
import type { OrderView } from "@/lib/orders/types";
import type { OrderVoucherQuote } from "@/lib/orders/voucher-types";
import { isPrepareAgain, isSerialCode, nextVoucherUseKey, voucherUseKey } from "@/lib/rewards/server";
import type { UseView } from "@/lib/rewards/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A voucher used at checkout (OCT-399). OctaP marks the voucher used on Sui, signed by the
 * customer; the store applies the benefit to this order. Core's use request carries no order, so
 * the store binds the voucher to the order itself, and a unique index lets it discount one order
 * at most. A voucher comes before points and never discounts the shipping fee.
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
  if (order.voucher_ownership_id) return { state: "applied", options: [] };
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

/**
 * Prepares the use of `serialCode` for this order: the bytes the customer's device signs. Nothing
 * is discounted yet; `applyOrderVoucher` does that once the chain has marked the voucher used.
 */
export async function prepareOrderVoucher(orderId: string, memberId: string, body: unknown): Promise<UseView> {
  const serialCode = (body as { serialCode?: unknown } | null)?.serialCode;
  if (!isSerialCode(serialCode)) throw new OrderError(400, "invalid_request", "Choose a voucher.");
  const order = await loadOrder(orderId, memberId);
  if (order.voucher_ownership_id) throw new OrderError(409, "voucher_applied", "This order already has a voucher.");
  const closed = closedReason(order);
  if (closed) throw new OrderError(409, "voucher_closed", closed);
  // a points approval still settling could change the total under the voucher
  await assertNoRedemptionInFlight(order);

  const client = getOctapClient();
  const voucher = (await client.listMemberVouchers(memberId)).find((o) => o.serialCode === serialCode);
  if (!voucher || voucher.status !== "AVAILABLE") {
    throw new OrderError(404, "voucher_not_found", "You don't hold a voucher with that code that's ready to use.");
  }
  const check = voucherDiscount(voucher.voucher, order.subtotal_minor);
  if (!check.ok) throw new OrderError(409, "voucher_not_eligible", check.reason);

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
  if (use.status === "REDEEMED") throw new OrderError(409, "already_used", "This voucher was already used.");
  if (!use.digest || !use.transactionBytes) {
    throw new OrderError(409, "in_progress", "This voucher is still being confirmed. Try again in a moment.");
  }
  return {
    ownershipId: use.voucherOwnershipId,
    serialCode: use.serialCode,
    title: use.voucherTitle,
    discountType: use.discountType ?? null,
    discountValue: use.discountValue ?? null,
    digest: use.digest,
    transactionBytes: use.transactionBytes,
  };
}

/**
 * Puts a used voucher's discount on the order. Only once the chain has marked it used
 * (REDEEMED), only on a pending order without a voucher or points, and only one order per
 * voucher (a unique index). Calling it again for the same voucher returns the order as it is.
 */
export async function applyOrderVoucher(orderId: string, memberId: string, body: unknown): Promise<OrderView> {
  const ownershipId = (body as { ownershipId?: unknown } | null)?.ownershipId;
  if (typeof ownershipId !== "string" || !ownershipId) throw new OrderError(400, "invalid_request", "Choose a voucher.");
  const order = await loadOrder(orderId, memberId);
  if (order.voucher_ownership_id === ownershipId) return getOrderView(order.id);

  const voucher = (await getOctapClient().listMemberVouchers(memberId)).find((o) => o.id === ownershipId);
  if (!voucher) throw new OrderError(404, "voucher_not_found", "You don't hold that voucher.");
  if (voucher.status !== "REDEEMED") {
    throw new OrderError(409, "confirming", "The voucher is still being confirmed on-chain. Try again in a moment.");
  }
  await applyUsedVoucher(order, voucher);
  return getOrderView(order.id);
}

async function applyUsedVoucher(order: OrderRow, voucher: VoucherOwnershipDto): Promise<void> {
  if (order.voucher_ownership_id) throw new OrderError(409, "voucher_applied", "This order already has a voucher.");
  const closed = closedReason(order);
  if (closed) throw new OrderError(409, "voucher_closed", closed);
  const check = voucherDiscount(voucher.voucher, order.subtotal_minor);
  if (!check.ok) throw new OrderError(409, "voucher_not_eligible", check.reason);

  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .update({
      voucher_ownership_id: voucher.id,
      voucher_title: voucher.voucher?.title ?? "Voucher",
      voucher_discount_minor: check.discountMinor,
      total_paid_minor: Math.max(0, order.subtotal_minor - check.discountMinor),
    })
    .eq("id", order.id)
    .eq("status", "pending")
    .eq("discount_minor", 0)
    .is("voucher_ownership_id", null)
    .select("id");
  // 23505: the unique index, so this voucher already discounts another order
  if (error?.code === "23505") throw new OrderError(409, "voucher_used_elsewhere", "This voucher was used on another order.");
  if (error) throw new Error(`Could not apply the voucher to order ${order.id}: ${error.message}`);
  if (!data || data.length === 0) throw new OrderError(409, "voucher_closed", "The order changed. Reload it and try again.");
}

/**
 * Before paying: a voucher the customer signed for this order but that was never applied (the page
 * closed in between) is applied now, so a used voucher is never lost on an order it was meant for.
 * An unsigned one is left alone: the voucher was not used.
 */
export async function settleOrderVoucher(order: OrderRow): Promise<void> {
  if (order.voucher_ownership_id || order.status !== "pending" || order.discount_minor > 0) return;
  const { data: ops, error } = await getSupabaseAdmin()
    .from("octap_ops")
    .select("voucher_ownership_id")
    .eq("order_id", order.id)
    .eq("kind", "voucher_use")
    .not("voucher_ownership_id", "is", null);
  if (error) throw new Error(`Could not read the vouchers of order ${order.id}: ${error.message}`);
  const ids = new Set((ops ?? []).map((op) => op.voucher_ownership_id as string));
  if (ids.size === 0) return;
  const used = (await getOctapClient().listMemberVouchers(order.member_id)).find(
    (o) => ids.has(o.id) && o.status === "REDEEMED",
  );
  if (!used) return;
  try {
    await applyUsedVoucher(order, used);
  } catch (error) {
    // already on another order, or no longer eligible: pay as the order stands
    if (!(error instanceof OrderError)) throw error;
  }
}
