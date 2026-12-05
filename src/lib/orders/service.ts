import "server-only";

import type { EarnPointsRequest, EarnPointsResponse, LoyaltyTransactionDto } from "@octap/sdk";

import { getOctapServerEnv } from "@/lib/env";
import { recordOp, type OctapOpRow } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { canTransition, isOpStatus, statusGuard } from "@/lib/octap/status";
import type {
  EarnFailureReason,
  EarnView,
  OrderItemView,
  OrderStatus,
  OrderSummary,
  OrderView,
  PayResponse,
} from "@/lib/orders/types";
import { releaseStaleHolds } from "@/lib/orders/holds";
import { assertNoRedemptionInFlight, returnRedeemedPoints } from "@/lib/orders/redeem";
import { settleOrderVoucher } from "@/lib/orders/voucher";
import { getPaymentProvider } from "@/lib/payments";
import { checkShipping, SHIPPING_FEE_MINOR } from "@/lib/shipping";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** A refusal the order routes map to an HTTP response. */
export class OrderError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "OrderError";
  }
}

export interface OrderRow {
  id: string;
  member_id: string;
  status: OrderStatus;
  subtotal_minor: number;
  points_redeemed: number;
  discount_minor: number;
  /** The goods total after any points discount: what points are earned on. */
  total_paid_minor: number;
  shipping_minor: number;
  /** What the customer pays: `total_paid_minor + shipping_minor` (a generated column). */
  charge_minor: number;
  recipient_name: string | null;
  recipient_phone: string | null;
  shipping_address: string | null;
  /** What the order's vouchers take off together (the sum of their `discount_minor`). */
  voucher_discount_minor: number;
  /** The order's vouchers (`order_vouchers`), sorted by `position` once loaded. */
  order_vouchers: OrderVoucherRow[];
  payment_provider: string | null;
  payment_ref: string | null;
  created_at: string;
}

/** One voucher on an order: a row of `order_vouchers`. */
export interface OrderVoucherRow {
  ownership_id: string;
  /** Null only on a voucher carried over from before stacking, as are its serial and terms. */
  voucher_id: string | null;
  serial_code: string | null;
  title: string;
  discount_type: "FIXED_AMOUNT" | "PERCENTAGE" | null;
  /** `numeric`: PostgREST may send it as a string. */
  discount_value: number | string | null;
  max_discount_minor: number | null;
  discount_minor: number;
  state: "selected" | "used";
  position: number;
  /** Set once the order is refunded: whether the used voucher was given back as a new one. */
  return_state: "returned" | "not_returned" | null;
  return_note: string | null;
}

const ORDER_COLUMNS =
  "id, member_id, status, subtotal_minor, points_redeemed, discount_minor, total_paid_minor, shipping_minor, charge_minor, recipient_name, recipient_phone, shipping_address, voucher_discount_minor, payment_provider, payment_ref, created_at, order_vouchers(ownership_id, voucher_id, serial_code, title, discount_type, discount_value, max_discount_minor, discount_minor, state, position, return_state, return_note)";

/** Puts an order's vouchers in the order they were added. */
function withSortedVouchers<T extends OrderRow>(order: T): T {
  order.order_vouchers = [...(order.order_vouchers ?? [])].sort((a, b) => a.position - b.position);
  return order;
}

/** Whether the order has vouchers waiting to be used on chain (selected, not used yet). */
export function hasSelectedVouchers(order: OrderRow): boolean {
  return order.order_vouchers.some((v) => v.state === "selected");
}

const MAX_LINES = 20;
const MAX_QTY = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How long an earn call with an unknown outcome is left alone before the server checks it again. */
const UNKNOWN_OUTCOME_RECHECK_MS = 10_000;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** The order, only if it belongs to `memberId`. Someone else's order reads as missing. */
export async function loadOrder(orderId: string, memberId: string): Promise<OrderRow> {
  if (!UUID.test(orderId)) throw new OrderError(404, "order_not_found", "Order not found.");
  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("id", orderId)
    .eq("member_id", memberId)
    .maybeSingle<OrderRow>();
  if (error) throw new Error(`Could not load order ${orderId}: ${error.message}`);
  if (!data) throw new OrderError(404, "order_not_found", "Order not found.");
  return withSortedVouchers(data);
}

export async function reloadOrder(orderId: string): Promise<OrderRow> {
  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("id", orderId)
    .single<OrderRow>();
  if (error) throw new Error(`Could not load order ${orderId}: ${error.message}`);
  return withSortedVouchers(data);
}

interface ItemRow {
  product_id: string;
  variant_id: string | null;
  size: string | null;
  color: string | null;
  qty: number;
  unit_minor: number;
  products: { name: string; image_url: string; slug: string } | null;
}

async function loadItems(orderId: string): Promise<OrderItemView[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("order_items")
    .select("product_id, variant_id, size, color, qty, unit_minor, products(name, image_url, slug)")
    .eq("order_id", orderId)
    .order("product_id")
    .order("variant_id")
    .returns<ItemRow[]>();
  if (error) throw new Error(`Could not load items of order ${orderId}: ${error.message}`);
  return (data ?? []).map((row) => ({
    productId: row.product_id,
    variantId: row.variant_id,
    slug: row.products?.slug ?? null,
    name: row.products?.name ?? row.product_id,
    imageUrl: row.products?.image_url ?? null,
    size: row.size,
    color: row.color,
    qty: row.qty,
    unitMinor: row.unit_minor,
  }));
}

/** This order's earn ops, oldest first. The last one is the attempt that counts. */
async function loadEarnOps(orderId: string): Promise<OctapOpRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("octap_ops")
    .select("*")
    .eq("order_id", orderId)
    .eq("kind", "earn")
    .order("created_at", { ascending: true })
    .returns<OctapOpRow[]>();
  if (error) throw new Error(`Could not load earn ops of order ${orderId}: ${error.message}`);
  return data ?? [];
}

// ---------------------------------------------------------------------------
// Creating
// ---------------------------------------------------------------------------

function parseItems(body: unknown): Map<string, number> {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length === 0) {
    throw new OrderError(400, "empty_cart", "Your cart is empty.");
  }
  if (items.length > MAX_LINES) {
    throw new OrderError(400, "too_many_items", `An order holds at most ${MAX_LINES} items.`);
  }
  const quantities = new Map<string, number>();
  for (const item of items) {
    const { variantId, qty } = (item ?? {}) as { variantId?: unknown; qty?: unknown };
    if (typeof variantId !== "string" || !variantId || typeof qty !== "number" || !Number.isInteger(qty) || qty < 1) {
      throw new OrderError(400, "invalid_item", "Each item needs a size and colour, and a whole quantity of at least 1.");
    }
    const total = (quantities.get(variantId) ?? 0) + qty;
    if (total > MAX_QTY) {
      throw new OrderError(400, "invalid_item", `At most ${MAX_QTY} of one item per order.`);
    }
    quantities.set(variantId, total);
  }
  return quantities;
}

interface VariantPriceRow {
  id: string;
  product_id: string;
  size: string;
  color: string;
  stock: number;
  products: { name: string; price_minor: number } | null;
}

/**
 * Creates a `pending` order for `memberId`. The browser sends variant ids, quantities and the
 * recipient only: prices, the shipping fee and every total come from the server. Stock is checked
 * here so the customer hears early, but it is only taken when they pay (`start_payment`).
 */
export async function createOrder(memberId: string, body: unknown): Promise<OrderView> {
  const quantities = parseItems(body);
  const shipping = checkShipping((body as { shipping?: unknown } | null)?.shipping);
  if (!shipping.ok) throw new OrderError(400, `invalid_${shipping.field}`, shipping.message);
  const db = getSupabaseAdmin();
  await releaseStaleHolds();

  const ids = [...quantities.keys()];
  const { data: variants, error: variantsError } = await db
    .from("product_variants")
    .select("id, product_id, size, color, stock, products(name, price_minor)")
    .in("id", ids)
    .returns<VariantPriceRow[]>();
  if (variantsError) throw new Error(`Could not load products: ${variantsError.message}`);
  const byId = new Map((variants ?? []).map((v) => [v.id, v]));
  const unknown = ids.filter((id) => !byId.get(id)?.products);
  if (unknown.length > 0) {
    throw new OrderError(400, "unknown_product", "Some items in your cart are no longer sold. Remove them and try again.");
  }
  const short = ids.map((id) => byId.get(id)!).find((v) => v.stock < quantities.get(v.id)!);
  if (short) {
    const left = short.stock === 0 ? "is sold out" : `has only ${short.stock} left`;
    throw new OrderError(409, "out_of_stock", `${short.products!.name} (${short.size}, ${short.color}) ${left}.`);
  }

  const lines = ids.map((id) => {
    const v = byId.get(id)!;
    return {
      product_id: v.product_id,
      variant_id: v.id,
      size: v.size,
      color: v.color,
      qty: quantities.get(id)!,
      unit_minor: v.products!.price_minor,
    };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.unit_minor, 0);

  const { data: order, error: orderError } = await db
    .from("orders")
    .insert({
      member_id: memberId,
      status: "pending",
      subtotal_minor: subtotal,
      total_paid_minor: subtotal,
      shipping_minor: SHIPPING_FEE_MINOR,
      recipient_name: shipping.details.recipientName,
      recipient_phone: shipping.details.phone,
      shipping_address: shipping.details.address,
    })
    .select(ORDER_COLUMNS)
    .single<OrderRow>();
  if (orderError) throw new Error(`Could not create the order: ${orderError.message}`);

  const { error: itemsError } = await db.from("order_items").insert(lines.map((line) => ({ ...line, order_id: order.id })));
  if (itemsError) {
    // PostgREST has no multi-statement transaction: undo the order so no empty order is left behind
    await db.from("orders").delete().eq("id", order.id);
    throw new Error(`Could not save the order items: ${itemsError.message}`);
  }

  return getOrderView(order.id);
}

// ---------------------------------------------------------------------------
// Paying
// ---------------------------------------------------------------------------

/**
 * Holds a pending order's stock (`hold_order_stock`) before anything is spent on it: Pay calls it
 * first, and a chosen voucher is used on chain only after it. Holding again is a no-op. When an
 * item has sold out, the points spent on the order go back to the customer and Pay stops with 409
 * `out_of_stock`; nothing else was spent, since the voucher step comes after.
 */
export async function holdOrderStock(order: OrderRow): Promise<void> {
  if (order.status !== "pending") return;
  await releaseStaleHolds();
  const { error } = await getSupabaseAdmin().rpc("hold_order_stock", { p_order_id: order.id });
  if (error?.message === "out_of_stock") throw await soldOut(order, error.details);
  if (error) throw new Error(`Could not hold the stock of order ${order.id}: ${error.message}`);
}

/**
 * Starts (or resumes) the payment of a `pending` order.
 *
 * It first holds the order's stock ({@link holdOrderStock}). Then the `start_payment` database
 * function moves the order `pending → awaiting_payment` in the same transaction that keeps that
 * hold, so of two concurrent clicks only one moves the order; the other reads the order as it now
 * stands. An order already `awaiting_payment` restarts its provider (a retry after a crash, or the
 * second click). A paid order is returned as it is.
 */
export async function payOrder(orderId: string, memberId: string): Promise<PayResponse> {
  let order = await loadOrder(orderId, memberId);
  const provider = getPaymentProvider();

  // a signed redemption still settling could change the total after payment
  if (order.status === "pending") await assertNoRedemptionInFlight(order);
  // selected vouchers must be used on chain (signed when paying) before the total is charged
  if (order.status === "pending" && hasSelectedVouchers(order)) {
    await settleOrderVoucher(order);
    order = await reloadOrder(order.id);
    if (hasSelectedVouchers(order)) {
      throw new OrderError(409, "voucher_unsigned", "Confirm the vouchers before paying, or remove them.");
    }
  }
  // the goods before the money: nothing is charged for an order whose items are gone
  await holdOrderStock(order);

  if (order.status === "pending") {
    // One transaction moves the order and takes its stock, so of two customers paying for the
    // last unit only one gets it. A second click finds the order already moved and changes nothing.
    const { error } = await getSupabaseAdmin().rpc("start_payment", {
      p_order_id: order.id,
      // nothing to collect: no provider is involved
      p_provider: order.charge_minor > 0 ? provider.name : "none",
    });
    if (error?.message === "out_of_stock") throw await soldOut(order, error.details);
    if (error) throw new Error(`Could not start the payment: ${error.message}`);
    order = await reloadOrder(order.id);
  }

  if (order.status === "payment_failed") {
    throw new OrderError(409, "payment_failed", "This payment failed. Place the order again.");
  }

  let redirectUrl: string | null = null;
  if (order.status === "awaiting_payment" && order.charge_minor <= 0) {
    // A 0đ order never goes to a provider (VNPay refuses a zero amount): it is paid as it is.
    await markPaidAndEarn(order.id);
  } else if (order.status === "awaiting_payment") {
    const started = await provider.start({
      id: order.id,
      // goods after any points discount, plus shipping
      amountMinor: order.charge_minor,
      description: `Thread & Co. order ${order.id.slice(0, 8)}`,
    });
    redirectUrl = started.redirectUrl ?? null;
    if (started.paid) await markPaidAndEarn(order.id);
  }

  return { order: await getOrderView(order.id), redirectUrl };
}

/**
 * The 409 for a payment that found an item sold out, naming the item when it can. Points spent
 * on the order are given back first, and the message says whether they are.
 */
async function soldOut(order: OrderRow, variantId: string | undefined): Promise<OrderError> {
  const points = await returnRedeemedPoints(order);
  const pointsNote =
    points === "returned"
      ? " The points you used on it are back in your balance."
      : points === "pending"
        ? " We couldn't return the points you used on it yet: press Pay again to retry."
        : "";

  let item = "An item in this order";
  if (variantId) {
    const { data } = await getSupabaseAdmin()
      .from("product_variants")
      .select("size, color, products(name)")
      .eq("id", variantId)
      .maybeSingle<{ size: string; color: string; products: { name: string } | null }>();
    if (data?.products) item = `${data.products.name} (${data.size}, ${data.color})`;
  }
  return new OrderError(409, "out_of_stock", `${item} sold out before you paid. Place the order again without it.${pointsNote}`);
}

/**
 * Gives an order's stock back, once: for a failed payment or a refund. A second call (a repeated
 * IPN, a retried refund) finds nothing left to give back and does nothing.
 */
export async function releaseOrderStock(orderId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("release_order_stock", { p_order_id: orderId });
  if (error) throw new Error(`Could not give back the stock of order ${orderId}: ${error.message}`);
}

/**
 * Marks an order paid once its provider has confirmed the payment, then earns
 * points on the amount paid. Safe to call any number of times:
 * - `awaiting_payment → paid` is one conditional update, so only one caller moves it;
 * - the earn runs under a key derived from the order, so a repeat returns the
 *   original earn instead of a second one.
 */
export async function markPaidAndEarn(orderId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("orders")
    .update({ status: "paid" })
    .eq("id", orderId)
    .eq("status", "awaiting_payment");
  if (error) throw new Error(`Could not mark order ${orderId} paid: ${error.message}`);

  const order = await reloadOrder(orderId);
  if (order.status === "paid") await ensureEarn(order, { retryAfterFailure: false });
}

// ---------------------------------------------------------------------------
// Earning
// ---------------------------------------------------------------------------

/** `earn-<orderId>` for the first attempt, then `earn-<orderId>-2`, `-3`, ... after a failure. */
function earnKey(orderId: string, attempt: number): string {
  return attempt === 1 ? `earn-${orderId}` : `earn-${orderId}-${attempt}`;
}

async function callEarn(order: OrderRow, key: string): Promise<void> {
  const request: EarnPointsRequest = {
    organizationEndUserId: order.member_id,
    purchaseAmount: order.total_paid_minor,
    idempotencyKey: key,
    receiptReference: order.id,
  };
  // An optional Owner campaign multiplies the earn. Core answers 422 if it is not live: never a silent base-rate earn.
  const campaignId = getOctapServerEnv()?.campaignId;
  if (campaignId) request.campaignId = campaignId;
  try {
    await recordOp<EarnPointsResponse>("earn", key, request, () => getOctapClient().earnPoints(request), {
      memberId: order.member_id,
      orderId: order.id,
    });
  } catch (error) {
    // The order stays paid whatever happens to the earn. recordOp stored the error on the op;
    // the order view turns it into a message.
    console.error(`earn for order ${order.id} (${key}) did not go through`, error instanceof Error ? error.message : error);
  }
}

/**
 * Makes sure a paid order has an earn on `total_paid_minor`, the amount after any
 * points discount.
 * - Nothing paid: nothing to earn.
 * - No attempt yet (e.g. a crash after "paid"): earn with the first key.
 * - Last attempt's outcome unknown (network error, timeout, 409, 429, 5xx): look the key
 *   up in Core first, and if Core doesn't have it, retry with the SAME key.
 * - Last attempt FAILED: a new key, but only when the customer asks (`retryAfterFailure`).
 * - Last attempt accepted (PENDING with a transaction) or settled: nothing to do.
 */
async function ensureEarn(order: OrderRow, { retryAfterFailure }: { retryAfterFailure: boolean }): Promise<void> {
  if (order.total_paid_minor <= 0) return;
  const ops = await loadEarnOps(order.id);
  const latest = ops.at(-1);

  if (!latest) return callEarn(order, earnKey(order.id, 1));

  if (latest.status === "FAILED") {
    if (retryAfterFailure && failureReason(latest) !== "too_small") {
      await callEarn(order, earnKey(order.id, ops.length + 1));
    }
    return;
  }

  if (isUnknownOutcome(latest)) {
    if (Date.now() - Date.parse(latest.updated_at) < UNKNOWN_OUTCOME_RECHECK_MS) return;
    const tx = await findTransaction(order.member_id, (t) => t.idempotencyKey === latest.idempotency_key);
    if (tx) await adoptTransaction(latest, tx);
    else await callEarn(order, latest.idempotency_key);
  }
}

/** An op that was sent but never got an answer: no response stored and not settled. */
function isUnknownOutcome(op: OctapOpRow): boolean {
  return (op.status === "PENDING" || op.status === null) && op.response == null;
}

/** Looks a transaction up in the member's recent history (Core has no lookup by id or key). */
export async function findTransaction(
  memberId: string,
  match: (tx: LoyaltyTransactionDto) => boolean,
): Promise<LoyaltyTransactionDto | null> {
  let cursor: string | undefined;
  for (let page = 0; page < 3; page++) {
    const result = await getOctapClient().listTransactions(memberId, { limit: 100, cursor });
    const found = result.items.find(match);
    if (found) return found;
    if (!result.nextCursor) return null;
    cursor = result.nextCursor;
  }
  return null;
}

/**
 * Copies what Core reports about an op's transaction onto the op. Core's own record
 * counts like a webhook (`status.ts`): the status only moves forward, and FAILED stays.
 */
export async function adoptTransaction(op: OctapOpRow, tx: LoyaltyTransactionDto): Promise<void> {
  const db = getSupabaseAdmin();
  if (op.transaction_id !== tx.id || op.response == null) {
    const patch: Record<string, unknown> = { transaction_id: tx.id };
    if (op.response == null) patch.response = tx;
    const { error } = await db.from("octap_ops").update(patch).eq("id", op.id);
    if (error) console.error(`Could not link op ${op.id} to transaction ${tx.id}`, error.message);
  }
  if (!isOpStatus(tx.status) || tx.status === op.status) return;
  const { error } = await db
    .from("octap_ops")
    .update({ status: tx.status })
    .eq("id", op.id)
    .or(statusGuard(tx.status, "webhook"));
  if (error) console.error(`Could not update op ${op.id} from transaction ${tx.id}`, error.message);
}

/**
 * Brings the latest earn op up to date before the order is shown, and returns the
 * Core transaction behind it (for the confirmed points and the chain digest).
 */
async function syncEarn(order: OrderRow): Promise<{ ops: OctapOpRow[]; tx: LoyaltyTransactionDto | null }> {
  if (order.status === "paid") await ensureEarn(order, { retryAfterFailure: false });
  const ops = await loadEarnOps(order.id);
  const latest = ops.at(-1);
  if (!latest?.transaction_id) return { ops, tx: null };

  let tx: LoyaltyTransactionDto | null = null;
  try {
    tx = await findTransaction(order.member_id, (t) => t.id === latest.transaction_id);
  } catch (error) {
    // the page still renders from what octap_ops holds
    console.error(`Could not read transactions for order ${order.id}`, error instanceof Error ? error.message : error);
    return { ops, tx: null };
  }
  if (tx && isOpStatus(tx.status) && tx.status !== latest.status && canTransition(latest.status, tx.status, "webhook")) {
    await adoptTransaction(latest, tx);
    return { ops: await loadEarnOps(order.id), tx };
  }
  return { ops, tx };
}

/** Asks for one more earn after a failed one, under a new key. */
export async function retryEarn(orderId: string, memberId: string): Promise<OrderView> {
  const order = await loadOrder(orderId, memberId);
  if (order.status !== "paid") {
    throw new OrderError(409, "not_paid", "Points are earned only on a paid order.");
  }
  await ensureEarn(order, { retryAfterFailure: true });
  return getOrderView(order.id);
}

// ---------------------------------------------------------------------------
// The view the browser gets
// ---------------------------------------------------------------------------

interface StoredError {
  type?: string;
  statusCode?: number;
  message?: string;
}

function storedError(op: OctapOpRow): StoredError | null {
  return op.error && typeof op.error === "object" ? (op.error as StoredError) : null;
}

function failureReason(op: OctapOpRow): EarnFailureReason {
  const error = storedError(op);
  // a FAILED op that has a response was accepted, and the chain failed it later
  if (!error?.statusCode) return op.response != null ? "chain" : "other";
  if (error.statusCode === 422) return "budget";
  if (error.statusCode === 402) return "license";
  if (error.statusCode === 400 && /too small/i.test(error.message ?? "")) return "too_small";
  return "other";
}

function earnView(order: OrderRow, ops: OctapOpRow[], tx: LoyaltyTransactionDto | null): EarnView {
  const empty: EarnView = {
    state: "none",
    reason: null,
    message: null,
    transactionId: null,
    estimatedPoints: null,
    points: null,
    blockchainDigest: null,
    canRetry: false,
  };
  const latest = ops.at(-1);
  if (!latest) {
    if (order.status !== "paid" && order.status !== "refunded") return empty;
    // a paid order with no earn yet is being earned on (or nothing was paid)
    return { ...empty, state: order.total_paid_minor <= 0 ? "skipped" : "checking" };
  }

  const response = (latest.response ?? null) as Partial<EarnPointsResponse> | null;
  const base: EarnView = {
    ...empty,
    transactionId: latest.transaction_id,
    estimatedPoints: tx?.estimatedPoints ?? response?.estimatedPoints ?? null,
    points: tx?.pointsAmount ?? response?.pointsEarned ?? null,
    blockchainDigest: tx?.blockchainDigest ?? null,
  };

  switch (latest.status) {
    case "CONFIRMED":
      return { ...base, state: "confirmed" };
    case "REVERSED":
      return { ...base, state: "reversed" };
    case "FAILED": {
      const reason = failureReason(latest);
      return {
        ...base,
        state: "failed",
        reason,
        message: storedError(latest)?.message ?? null,
        canRetry: order.status === "paid" && reason !== "too_small",
      };
    }
    default:
      return { ...base, state: isUnknownOutcome(latest) ? "checking" : "pending" };
  }
}

function buildView(
  order: OrderRow,
  items: OrderItemView[],
  ops: OctapOpRow[] = [],
  tx: LoyaltyTransactionDto | null = null,
): OrderView {
  return {
    id: order.id,
    status: order.status,
    subtotalMinor: order.subtotal_minor,
    pointsRedeemed: order.points_redeemed,
    discountMinor: order.discount_minor,
    totalPaidMinor: order.total_paid_minor,
    vouchers: order.order_vouchers.map((v) => ({
      ownershipId: v.ownership_id,
      title: v.title,
      discountMinor: v.discount_minor,
      state: v.state,
      returnState: v.return_state,
      returnNote: v.return_note,
    })),
    voucherDiscountMinor: order.voucher_discount_minor,
    shippingMinor: order.shipping_minor,
    chargeMinor: order.charge_minor,
    shipping:
      order.recipient_name && order.recipient_phone && order.shipping_address
        ? { recipientName: order.recipient_name, phone: order.recipient_phone, address: order.shipping_address }
        : null,
    paymentProvider: order.payment_provider,
    createdAt: order.created_at,
    items,
    earn: earnView(order, ops, tx),
  };
}

export async function getOrderView(orderId: string): Promise<OrderView> {
  const order = await reloadOrder(orderId);
  const [items, earn] = await Promise.all([loadItems(order.id), syncEarn(order)]);
  return buildView(order, items, earn.ops, earn.tx);
}

/** The order as the customer sees it, with its earn brought up to date. */
export async function getOrderForMember(orderId: string, memberId: string): Promise<OrderView> {
  const order = await loadOrder(orderId, memberId);
  return getOrderView(order.id);
}

// ---------------------------------------------------------------------------
// Order history
// ---------------------------------------------------------------------------

const HISTORY_LIMIT = 50;

interface HistoryRow extends OrderRow {
  order_items: { qty: number; products: { name: string; image_url: string } | null }[];
}

/**
 * The customer's orders, newest first (at most 50). `memberId` comes from `verifyCustomer`, so a
 * customer only ever lists their own. Points come from each order's last earn op, as stored: the
 * history shows what the store knows without calling OctaP once per order; the order page
 * brings an earn up to date.
 */
export async function listOrdersForMember(memberId: string): Promise<OrderSummary[]> {
  const db = getSupabaseAdmin();
  const { data: orders, error } = await db
    .from("orders")
    .select(`${ORDER_COLUMNS}, order_items(qty, products(name, image_url))`)
    .eq("member_id", memberId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT)
    .returns<HistoryRow[]>();
  if (error) throw new Error(`Could not load the orders: ${error.message}`);
  if (!orders || orders.length === 0) return [];

  const { data: ops, error: opsError } = await db
    .from("octap_ops")
    .select("*")
    .in(
      "order_id",
      orders.map((o) => o.id),
    )
    .eq("kind", "earn")
    .order("created_at", { ascending: true })
    .returns<OctapOpRow[]>();
  if (opsError) throw new Error(`Could not load the orders' earns: ${opsError.message}`);
  const opsByOrder = new Map<string, OctapOpRow[]>();
  for (const op of ops ?? []) {
    if (!op.order_id) continue;
    opsByOrder.set(op.order_id, [...(opsByOrder.get(op.order_id) ?? []), op]);
  }

  return orders.map((order) => {
    const earn = earnView(order, opsByOrder.get(order.id) ?? [], null);
    const first = order.order_items[0]?.products ?? null;
    return {
      id: order.id,
      status: order.status,
      createdAt: order.created_at,
      chargeMinor: order.charge_minor,
      itemCount: order.order_items.reduce((sum, item) => sum + item.qty, 0),
      firstItemName: first?.name ?? null,
      firstItemImageUrl: first?.image_url ?? null,
      pointsRedeemed: order.points_redeemed,
      pointsEarned: earn.points ?? earn.estimatedPoints,
      earnState: earn.state,
    };
  });
}
