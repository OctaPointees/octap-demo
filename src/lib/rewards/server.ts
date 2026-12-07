import "server-only";

import { createHash } from "node:crypto";

import type { ClaimVoucherResponse, VoucherDto, VoucherOwnershipDto } from "@octap/sdk";
import { OctaApiError } from "@octap/sdk";

import { customerErrorResponse } from "@/lib/octap/customer";
import type { OctapOpKind, OctapOpRow } from "@/lib/octap/ops";
import { getOctapClient } from "@/lib/octap/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { CatalogVoucher, ClaimView, MemberVoucher, OwnershipStatus, RewardsErrorCode } from "@/lib/rewards/types";

// ---------------------------------------------------------------------------------------------
// Idempotency keys
//
// A claim or a use is one intent, retried under one key: a double click, a second tab or a
// network retry all reach Core with the same key and get the same result back. The attempt
// number `n` at the end of the key comes from `octap_ops`, never from the browser, and only
// moves on once the previous attempt is over.
// ---------------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SERIAL = /^[a-zA-Z0-9_-]{1,100}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function isSerialCode(value: unknown): value is string {
  return typeof value === "string" && SERIAL.test(value);
}

interface Attempt {
  n: number;
  key: string;
  row: Pick<OctapOpRow, "status" | "voucher_ownership_id" | "error">;
}

/** The member's highest-numbered attempt whose key starts with `prefix`, if any. */
async function latestAttempt(kind: OctapOpKind, memberId: string, prefix: string): Promise<Attempt | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("octap_ops")
    .select("idempotency_key, status, voucher_ownership_id, error")
    .eq("kind", kind)
    .eq("member_id", memberId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`Could not read octap_ops: ${error.message}`);

  let latest: Attempt | null = null;
  for (const row of data ?? []) {
    const key = row.idempotency_key as string;
    if (!key.startsWith(prefix)) continue;
    const n = Number(key.slice(prefix.length));
    if (!Number.isSafeInteger(n) || n < 1) continue;
    if (!latest || n > latest.n) latest = { n, key, row: row as Attempt["row"] };
  }
  return latest;
}

const OPEN = new Set(["PENDING", "RESERVED"]);

/**
 * The key for this member's claim of this voucher.
 * - No earlier attempt: attempt 1.
 * - The latest attempt is still open (PENDING or RESERVED in `octap_ops`): reuse it, unless
 *   Core already settled that claim. An open row with no ownership yet is an unknown outcome
 *   (or a 409/429), so it is retried as it is.
 * - The latest attempt is settled (FAILED, CANCELLED, or a voucher already received): a new
 *   claim, attempt n + 1. Core's per-member limit still decides whether it may go through.
 */
export async function claimKey(memberId: string, voucherId: string): Promise<string> {
  const prefix = `claim-${memberId}-${voucherId}-`;
  const latest = await latestAttempt("voucher_claim", memberId, prefix);
  if (!latest) return `${prefix}1`;
  if (latest.row.status === null || OPEN.has(latest.row.status)) {
    const ownershipId = latest.row.voucher_ownership_id;
    if (!ownershipId) return latest.key;
    try {
      const claim = await getOctapClient().getVoucherClaim(ownershipId);
      if (claim.status === "RESERVED") return latest.key;
    } catch {
      // can't tell whether it settled: retrying the same key is always safe
      return latest.key;
    }
  }
  return `${prefix}${latest.n + 1}`;
}

/**
 * The key for reissuing a used voucher (OCT-263). Attempt 1, and the same key on every retry, so
 * an unknown outcome never reissues twice. Attempt n + 1 only once the latest attempt is over
 * without a voucher: it FAILED, or the chain refused the new voucher (CANCELLED), which OctaP
 * lets the store try again with a new key.
 */
export async function voucherReissueKey(memberId: string, ownershipId: string): Promise<string> {
  const prefix = `reissue-${ownershipId}-`;
  const latest = await latestAttempt("voucher_reissue", memberId, prefix);
  if (!latest) return `${prefix}1`;
  if (latest.row.status === "FAILED" || latest.row.status === "CANCELLED") return `${prefix}${latest.n + 1}`;
  return latest.key;
}

/**
 * One use is one order's set of vouchers: Core answers 409 to the same key with another set or
 * another `orderReference`, so both are in the key, as a stable hash (keys allow 100 characters).
 */
function voucherUsePrefix(orderId: string, serialCodes: readonly string[]): string {
  const tag = createHash("sha256")
    .update([orderId, ...[...serialCodes].sort()].join("|"))
    .digest("hex")
    .slice(0, 32);
  return `use-${tag}-`;
}

/**
 * The key for using these vouchers on this order. Attempt n + 1 only after the latest attempt FAILED. Core's
 * 409 "prepare it again with a new key" is not always visible in `octap_ops` (a prepared use is
 * recorded as AVAILABLE, a settled status, so later errors are not stored on it): the use route
 * catches that 409 itself and calls `nextVoucherUseKey`.
 */
export async function voucherUseKey(memberId: string, orderId: string, serialCodes: readonly string[]): Promise<string> {
  const prefix = voucherUsePrefix(orderId, serialCodes);
  const latest = await latestAttempt("voucher_use", memberId, prefix);
  if (!latest) return `${prefix}1`;
  if (latest.row.status === "FAILED" || isPrepareAgain(latest.row.error)) return `${prefix}${latest.n + 1}`;
  return latest.key;
}

/** The attempt after `key`. */
export function nextVoucherUseKey(key: string): string {
  const cut = key.lastIndexOf("-");
  return `${key.slice(0, cut + 1)}${Number(key.slice(cut + 1)) + 1}`;
}

const PREPARE_AGAIN = /prepare it again with a new key/i;

/** Core's 409 for a use that ended without being used: only a new key can start another. */
export function isPrepareAgain(error: unknown): boolean {
  if (error instanceof OctaApiError) return error.statusCode === 409 && PREPARE_AGAIN.test(error.message);
  if (error && typeof error === "object") {
    const e = error as { statusCode?: unknown; message?: unknown };
    return e.statusCode === 409 && typeof e.message === "string" && PREPARE_AGAIN.test(e.message);
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------------------------

/** An ACTIVE voucher whose terms are on-chain can be claimed. */
export function isClaimable(v: VoucherDto): boolean {
  return v.status === "ACTIVE" && v.publishStatus === "PUBLISHED";
}

export function toCatalogVoucher(v: VoucherDto): CatalogVoucher {
  return {
    id: v.id,
    title: v.title,
    description: v.description ?? null,
    pointsCost: v.pointsCost,
    discountType: v.discountType ?? null,
    discountValue: v.discountValue ?? null,
    perMemberLimit: v.perMemberLimit,
    remaining: typeof v.totalSupply === "number" ? Math.max(0, v.totalSupply - v.claimedCount) : null,
    startsAt: v.startsAt ?? null,
    expiresAt: v.expiresAt ?? null,
    validForDays: v.validForDays,
  };
}

export function toClaimView(c: ClaimVoucherResponse): ClaimView {
  return {
    ownershipId: c.voucherOwnershipId,
    voucherId: c.voucherId,
    serialCode: c.serialCode,
    status: c.status as OwnershipStatus,
    pointsCost: c.pointsCost ?? null,
    pointsDeducted: c.pointsDeducted,
    // only a claim still waiting for the customer's signature carries bytes
    digest: c.status === "RESERVED" ? (c.digest ?? null) : null,
    transactionBytes: c.status === "RESERVED" ? (c.transactionBytes ?? null) : null,
    expiresAt: c.expiresAt ?? null,
  };
}

export function toMemberVoucher(o: VoucherOwnershipDto): MemberVoucher {
  return {
    ownershipId: o.id,
    voucherId: o.voucherId,
    serialCode: o.serialCode,
    status: o.status as OwnershipStatus,
    claimedAt: o.claimedAt,
    redeemedAt: o.redeemedAt ?? null,
    expiresAt: o.expiresAt ?? null,
    title: o.voucher?.title ?? "Voucher",
    description: o.voucher?.description ?? null,
    discountType: o.voucher?.discountType ?? null,
    discountValue: o.voucher?.discountValue ?? null,
    pointsCost: o.voucher?.pointsCost ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export function rewardsError(status: number, error: RewardsErrorCode, message: string): Response {
  return Response.json({ error, message }, { status });
}

const RULES: { match: RegExp; status: number; code: RewardsErrorCode; message: (m: RegExpMatchArray) => string }[] = [
  {
    match: /per-member limit \((\d+)\)/i,
    status: 409,
    code: "limit_reached",
    message: (m) =>
      `You already hold the most of this voucher one member can have (${m[1]}). Use one first, or pick another voucher.`,
  },
  {
    match: /insufficient points/i,
    status: 422,
    code: "insufficient_points",
    message: () => "You don't have enough points for this voucher yet.",
  },
  {
    match: /completely depleted/i,
    status: 422,
    code: "voucher_unavailable",
    message: () => "All of these vouchers have been claimed.",
  },
  {
    match: /has not started/i,
    status: 422,
    code: "voucher_not_started",
    message: () => "This voucher hasn't started yet. Come back once it opens.",
  },
  {
    match: /not active|expires too soon|not published|no on-chain record/i,
    status: 422,
    code: "voucher_unavailable",
    message: () => "This voucher can't be claimed or used right now.",
  },
  {
    match: /status is currently REDEEMED/i,
    status: 409,
    code: "already_used",
    message: () => "This voucher was already used. Each voucher works once.",
  },
  {
    match: /status is currently EXPIRED|voucher has expired/i,
    status: 422,
    code: "voucher_expired",
    message: () => "This voucher has expired, so it can't be used.",
  },
  {
    match: /status is currently CANCELLED/i,
    status: 422,
    code: "voucher_cancelled",
    message: () => "This voucher was cancelled and its points returned, so it can't be used.",
  },
  {
    match: /status is currently RESERVED/i,
    status: 409,
    code: "in_progress",
    message: () => "This voucher is still being confirmed. Try again in a moment.",
  },
  {
    match: /no on-chain CreditAccount|no linked Sui address/i,
    status: 409,
    code: "in_progress",
    message: () => "Your membership is still being set up on-chain. Try again in a minute.",
  },
];

/**
 * Maps a rewards route failure to a response. Core's refusals become `{ error, message }`
 * with a message written for the shopper. Everything else goes to `customerErrorResponse`.
 */
export function rewardsErrorResponse(error: unknown): Response {
  if (!(error instanceof OctaApiError) || error.statusCode >= 500) return customerErrorResponse(error);

  for (const rule of RULES) {
    const m = error.message.match(rule.match);
    if (m) return rewardsError(rule.status, rule.code, rule.message(m));
  }
  if (error.statusCode === 404) return rewardsError(404, "not_found", "That voucher was not found.");
  if (error.statusCode === 409) {
    return rewardsError(409, "in_progress", "This is still being confirmed. Try again in a moment.");
  }
  if (error.statusCode === 429) return rewardsError(429, "rate_limited", "Too many requests. Wait a moment and try again.");
  if (error.statusCode === 401 || error.statusCode === 403) return customerErrorResponse(error);
  return rewardsError(422, "invalid_request", error.message);
}
