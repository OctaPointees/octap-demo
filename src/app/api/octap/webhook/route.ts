import { WEBHOOK_SIGNATURE_HEADER } from "@octap/contracts";
import { constructWebhookEvent, type WebhookEvent } from "@octap/sdk";
import { after } from "next/server";

import { getOctapWebhookSecret, NotConfiguredError } from "@/lib/env";
import { notifyLevelUp } from "@/lib/octap/level-up-notify";
import { applyEvent, effectOf } from "@/lib/octap/webhook-events";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * OctaP webhook receiver. The Owner registers `<store URL>/api/octap/webhook` in the
 * OctaP console and puts the secret it shows in OCTAP_WEBHOOK_SECRET.
 *
 * 1. Verifies `x-octap-webhook-signature` (`t=…,v1=…`) against the raw body. A bad or
 *    missing signature, or one more than 5 minutes old (a replay), gets 400 and nothing
 *    is stored or logged. The older `x-octap-signature` is not read: it has no timestamp.
 * 2. Stores the event once, keyed by its id (stable across retries and replays). A
 *    repeat answers 200 and changes nothing.
 * 3. Moves the matching `octap_ops` rows forward. No match yet still answers 200: the
 *    activity route applies the event once the op has its keys.
 * 4. `membership.level.changed` going up: emails the customer (`notifyLevelUp`), at most once per
 *    event, after the response is sent.
 *
 * A database failure answers 500 so OctaP retries the delivery.
 */
export async function POST(req: Request) {
  const secret = getOctapWebhookSecret();
  if (!secret) {
    return Response.json(
      { error: "not_configured", message: "OCTAP_WEBHOOK_SECRET is not set." },
      { status: 503 },
    );
  }

  // the exact bytes OctaP signed; never re-serialize parsed JSON
  const raw = await req.text();
  let event: WebhookEvent;
  try {
    event = constructWebhookEvent(raw, req.headers.get(WEBHOOK_SIGNATURE_HEADER) ?? undefined, secret);
  } catch {
    return Response.json({ error: "invalid_signature" }, { status: 400 });
  }
  if (!event || typeof event.id !== "string" || typeof event.type !== "string") {
    return Response.json({ error: "invalid_event" }, { status: 400 });
  }

  try {
    const db = getSupabaseAdmin();
    const effect = effectOf(event.type, event.data);

    const { data: inserted, error } = await db
      .from("octap_webhook_events")
      .upsert(
        { event_id: event.id, type: event.type, data: event.data ?? {}, member_id: effect.memberId },
        { onConflict: "event_id", ignoreDuplicates: true },
      )
      .select("event_id");
    if (error) throw new Error(`could not store webhook event: ${error.message}`);
    if (!inserted || inserted.length === 0) {
      return Response.json({ received: true, duplicate: true });
    }

    const opId = effect.matches.length > 0 ? await applyEvent(event.id, effect) : null;
    // A customer who moved up a level gets an email. It goes out after the 200 (the Worker's
    // waitUntil), so a slow Gmail never makes OctaP time out and retry. It never throws.
    after(() => notifyLevelUp(event.id, event.type, event.data));
    return Response.json({ received: true, matched: opId !== null });
  } catch (error) {
    if (error instanceof NotConfiguredError) {
      return Response.json({ error: "not_configured", message: error.message }, { status: 503 });
    }
    console.error("OctaP webhook", event.type, event.id, error instanceof Error ? error.message : error);
    return Response.json({ error: "internal" }, { status: 500 });
  }
}
