import "server-only";

import { isOpStatus, statusGuard, type OctapOpStatus } from "@/lib/octap/status";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** One `octap_ops` lookup an event triggers, and the status it moves those rows to. */
export interface OpMatch {
  column: "transaction_id" | "voucher_ownership_id";
  value: string;
  /** null: link the event only, the status stays as it is. */
  status: OctapOpStatus | null;
}

export interface EventEffect {
  /** The customer the event is about; null for organization-level events. */
  memberId: string | null;
  /** Applied in order. */
  matches: OpMatch[];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function match(column: OpMatch["column"], value: unknown, status: OctapOpStatus | null): OpMatch[] {
  const v = str(value);
  return v ? [{ column, value: v, status }] : [];
}

/**
 * What a webhook event changes in `octap_ops`. Works on the stored `type` and `data`
 * too, so the activity route can apply an event that arrived before its op had its
 * match keys.
 *
 * - `credits.earned`: links the earn; it is still PENDING.
 * - `credits.earn.confirmed` / `credits.earn.failed`: the earn becomes CONFIRMED / FAILED.
 * - `credits.redemption.confirmed`: a points spend becomes CONFIRMED. For a paid voucher
 *   claim the claim first becomes AVAILABLE (so the CONFIRMED that follows leaves it there).
 * - `credits.redemption.failed`: a points spend that will never confirm (rejected, or never
 *   signed) becomes FAILED; OctaP has released the held points.
 * - `credits.reversed`: the original becomes REVERSED; the reversal itself is CONFIRMED.
 * - `voucher.granted`: a free claim becomes the status the event carries (AVAILABLE).
 * - `voucher.redeemed` / `voucher.member_expired`: every op on that voucher becomes
 *   REDEEMED / EXPIRED.
 * - `membership.level.changed`: no op to move; kept with its customer, so the Inspector lists it.
 * - Voucher lifecycle events, `budget.low` and `webhook.test` have no customer: stored only.
 *   So are the events no store screen shows yet (`membership.*`, `member.created`,
 *   `voucher.member_expiring`).
 */
export function effectOf(type: string, data: unknown): EventEffect {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const memberId = str(d.organizationEndUserId);

  switch (type) {
    case "credits.earned":
      return { memberId, matches: match("transaction_id", d.transactionId, null) };
    case "credits.earn.confirmed":
      return { memberId, matches: match("transaction_id", d.transactionId, "CONFIRMED") };
    case "credits.earn.failed":
      return { memberId, matches: match("transaction_id", d.transactionId, "FAILED") };
    case "credits.redemption.confirmed": {
      const voucher = (d.voucher && typeof d.voucher === "object" ? d.voucher : {}) as Record<string, unknown>;
      return {
        memberId,
        matches: [
          ...match("voucher_ownership_id", voucher.voucherOwnershipId, "AVAILABLE"),
          ...match("transaction_id", d.transactionId, "CONFIRMED"),
        ],
      };
    }
    case "credits.redemption.failed":
      return { memberId, matches: match("transaction_id", d.transactionId, "FAILED") };
    case "credits.reversed":
      return {
        memberId,
        matches: [
          ...match("transaction_id", d.reversedTransactionId, "REVERSED"),
          ...match("transaction_id", d.reversalTransactionId, "CONFIRMED"),
        ],
      };
    case "voucher.granted":
      return {
        memberId,
        matches: match("voucher_ownership_id", d.voucherOwnershipId, isOpStatus(d.status) ? d.status : "AVAILABLE"),
      };
    case "voucher.redeemed":
      return { memberId, matches: match("voucher_ownership_id", d.voucherOwnershipId, "REDEEMED") };
    case "voucher.member_expired":
      return { memberId, matches: match("voucher_ownership_id", d.voucherOwnershipId, "EXPIRED") };
    case "membership.level.changed":
      return { memberId, matches: [] };
    default:
      return { memberId: null, matches: [] };
  }
}

/** The match keys an event refers to, for showing it next to its ops. */
export function eventKeys(type: string, data: unknown): string[] {
  return effectOf(type, data).matches.map((m) => `${m.column}:${m.value}`);
}

/**
 * Applies one stored event to its ops: moves each matched row forward (guarded, see
 * `@/lib/octap/status`) and links the event to the first op found. Only ops of the
 * event's own member are touched. Returns the linked op id, or null when no op has
 * the event's keys yet.
 */
export async function applyEvent(eventId: string, effect: EventEffect): Promise<string | null> {
  const db = getSupabaseAdmin();
  let linked: string | null = null;

  for (const m of effect.matches) {
    let find = db.from("octap_ops").select("id").eq(m.column, m.value);
    if (effect.memberId) find = find.eq("member_id", effect.memberId);
    const { data: ops, error } = await find.order("created_at", { ascending: true });
    if (error) throw new Error(`applyEvent: could not read octap_ops: ${error.message}`);
    if (!ops || ops.length === 0) continue;
    linked ??= (ops[0] as { id: string }).id;

    if (m.status) {
      let update = db.from("octap_ops").update({ status: m.status }).eq(m.column, m.value);
      if (effect.memberId) update = update.eq("member_id", effect.memberId);
      const { error: updateError } = await update.or(statusGuard(m.status, "webhook"));
      if (updateError) throw new Error(`applyEvent: could not update octap_ops: ${updateError.message}`);
    }
  }

  if (linked) {
    const { error } = await db
      .from("octap_webhook_events")
      .update({ op_id: linked })
      .eq("event_id", eventId)
      .is("op_id", null);
    if (error) throw new Error(`applyEvent: could not link event: ${error.message}`);
  }
  return linked;
}

/** How long an unlinked event keeps being retried against new ops. */
const BACKFILL_WINDOW_MS = 15 * 60 * 1000;

/**
 * Applies a member's recent events that found no op when they arrived: a webhook can
 * beat `recordOp` to saving the op's transaction or voucher id. Called on every
 * activity read, so such an event shows within one Inspector refresh.
 */
export async function backfillMemberEvents(memberId: string): Promise<void> {
  const since = new Date(Date.now() - BACKFILL_WINDOW_MS).toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from("octap_webhook_events")
    .select("event_id, type, data")
    .eq("member_id", memberId)
    .is("op_id", null)
    .gte("received_at", since)
    .order("received_at", { ascending: true })
    .limit(20);
  if (error) throw new Error(`backfillMemberEvents: ${error.message}`);

  for (const row of (data ?? []) as { event_id: string; type: string; data: unknown }[]) {
    const effect = effectOf(row.type, row.data);
    if (effect.matches.length > 0) await applyEvent(row.event_id, effect);
  }
}
