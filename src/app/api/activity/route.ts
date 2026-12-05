import { customerErrorResponse, requireMember } from "@/lib/octap/customer";
import type { OctapOpKind, OctapOpRow } from "@/lib/octap/ops";
import type { OctapOpStatus } from "@/lib/octap/status";
import { backfillMemberEvents, eventKeys } from "@/lib/octap/webhook-events";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface ActivityWebhook {
  eventId: string;
  type: string;
  receivedAt: string;
  data: unknown;
}

export interface ActivityOp {
  id: string;
  kind: OctapOpKind;
  /** The SDK method the store called. */
  method: string;
  idempotencyKey: string;
  status: OctapOpStatus | null;
  transactionId: string | null;
  voucherOwnershipId: string | null;
  orderId: string | null;
  request: unknown;
  response: unknown;
  error: unknown;
  createdAt: string;
  updatedAt: string;
  /** Webhooks about this op, oldest first. */
  webhooks: ActivityWebhook[];
}

/** An email the store sent the customer because of a webhook, e.g. on a level up. */
export interface ActivityEmail {
  id: string;
  eventId: string;
  kind: string;
  toEmail: string | null;
  subject: string;
  bodyText: string;
  /** `sent`, `logged` (no email provider set up), `skipped`, `failed`, or `sending`. */
  status: string;
  error: string | null;
  createdAt: string;
}

export interface ActivityResponse {
  ops: ActivityOp[];
  /** The member's webhooks that match none of the ops listed, newest first. */
  otherWebhooks: ActivityWebhook[];
  /** Emails the store sent the member, newest first. */
  emails: ActivityEmail[];
  serverTime: string;
}

const METHODS: Record<OctapOpKind, string> = {
  earn: "earnPoints",
  redeem_reserve: "reservePosRedemption",
  redeem_finalize: "finalizePosRedemption",
  reverse: "reverseTransaction",
  voucher_claim: "claimVoucher",
  voucher_use: "prepareVoucherUse / finalizeVoucherUse",
  voucher_reissue: "reissueVoucher",
  verify_customer: "verifyCustomer",
};

const OP_LIMIT = 25;
const EVENT_LIMIT = 100;
const EMAIL_LIMIT = 10;

/** Field names whose values never reach the browser: keys, tokens, signatures, bytes to sign. */
const HIDDEN_KEY = /token|signature|secret|api[-_]?key|authorization|password|bytes|jwt|proof|salt/i;
const MAX_STRING = 160;

/** A copy safe to show in the Inspector: hidden fields masked, long strings cut. */
function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[…]";
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        HIDDEN_KEY.test(k) && v !== null ? "[hidden]" : redact(v, depth + 1),
      ]),
    );
  }
  return value;
}

interface EmailRow {
  id: string;
  event_id: string;
  kind: string;
  to_email: string | null;
  subject: string;
  body_text: string;
  status: string;
  error: string | null;
  created_at: string;
}

interface EventRow {
  event_id: string;
  type: string;
  data: unknown;
  op_id: string | null;
  received_at: string;
}

/**
 * The signed-in customer's OctaP calls (`octap_ops`), newest first, each with the
 * webhooks that refer to it. Applies any of the member's webhooks that arrived before
 * their op had its keys, first. Never returns API keys, tokens or signatures.
 */
export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const db = getSupabaseAdmin();

    await backfillMemberEvents(member.memberId);

    const [opsResult, eventsResult, emailsResult] = await Promise.all([
      db
        .from("octap_ops")
        .select("*")
        .eq("member_id", member.memberId)
        .order("created_at", { ascending: false })
        .limit(OP_LIMIT),
      db
        .from("octap_webhook_events")
        .select("event_id, type, data, op_id, received_at")
        .eq("member_id", member.memberId)
        .order("received_at", { ascending: false })
        .limit(EVENT_LIMIT),
      db
        .from("customer_emails")
        .select("id, event_id, kind, to_email, subject, body_text, status, error, created_at")
        .eq("member_id", member.memberId)
        .order("created_at", { ascending: false })
        .limit(EMAIL_LIMIT),
    ]);
    if (opsResult.error) throw new Error(`could not read octap_ops: ${opsResult.error.message}`);
    if (eventsResult.error) throw new Error(`could not read webhook events: ${eventsResult.error.message}`);
    if (emailsResult.error) throw new Error(`could not read customer emails: ${emailsResult.error.message}`);

    const rows = (opsResult.data ?? []) as OctapOpRow[];
    const ops: ActivityOp[] = rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      method: METHODS[row.kind] ?? row.kind,
      idempotencyKey: row.idempotency_key,
      status: row.status,
      transactionId: row.transaction_id,
      voucherOwnershipId: row.voucher_ownership_id,
      orderId: row.order_id,
      request: redact(row.request),
      response: redact(row.response),
      error: redact(row.error),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      webhooks: [],
    }));

    // an event belongs to every listed op sharing one of its keys (a voucher.redeemed
    // concerns both the claim and the use), plus the op it was linked to
    const byKey = new Map<string, ActivityOp[]>();
    const byId = new Map(ops.map((op) => [op.id, op]));
    const addKey = (key: string, op: ActivityOp) => byKey.set(key, [...(byKey.get(key) ?? []), op]);
    for (const op of ops) {
      if (op.transactionId) addKey(`transaction_id:${op.transactionId}`, op);
      if (op.voucherOwnershipId) addKey(`voucher_ownership_id:${op.voucherOwnershipId}`, op);
    }

    const otherWebhooks: ActivityWebhook[] = [];
    for (const row of (eventsResult.data ?? []) as EventRow[]) {
      const hook: ActivityWebhook = {
        eventId: row.event_id,
        type: row.type,
        receivedAt: row.received_at,
        data: redact(row.data),
      };
      const targets = new Set<ActivityOp>();
      const linked = row.op_id ? byId.get(row.op_id) : undefined;
      if (linked) targets.add(linked);
      for (const key of eventKeys(row.type, row.data)) for (const op of byKey.get(key) ?? []) targets.add(op);
      if (targets.size === 0) otherWebhooks.push(hook);
      for (const op of targets) op.webhooks.unshift(hook); // events are newest first; keep each op's oldest first
    }

    const emails: ActivityEmail[] = ((emailsResult.data ?? []) as EmailRow[]).map((row) => ({
      id: row.id,
      eventId: row.event_id,
      kind: row.kind,
      toEmail: row.to_email,
      subject: row.subject,
      bodyText: row.body_text,
      status: row.status,
      error: row.error,
      createdAt: row.created_at,
    }));

    const body: ActivityResponse = { ops, otherWebhooks, emails, serverTime: new Date().toISOString() };
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return customerErrorResponse(error);
  }
}
