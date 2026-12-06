import "server-only";

import { getStoreUrl } from "@/lib/env";
import { levelUpEmail, levelUpOf } from "@/lib/email/level-up";
import { sendEmail } from "@/lib/email/send";
import { getMemberProfile } from "@/lib/octap/member-profile";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Emails a customer who moved up a membership level. Runs for every stored webhook event and does
 * nothing unless it is a `membership.level.changed` going `UP`.
 *
 * 1. Claims the event in `customer_emails` (unique `event_id`): a retried or replayed delivery finds
 *    the row and sends nothing.
 * 2. Reads the customer's name and email from OctaP (`getMemberProfile`, API key).
 * 3. Sends from the store's Gmail account, or only logs the email when Gmail isn't set up, and
 *    records the outcome.
 *
 * Never throws: a failed email is recorded as `failed` and must not make OctaP retry the webhook.
 *
 * At most once, on purpose: the claim comes before the send. If the Worker stops between the two,
 * the row stays `sending` and is never retried, so a customer may miss an email but never gets two.
 * A `sending` row in the Inspector that never moves is that case.
 */
export async function notifyLevelUp(eventId: string, type: string, data: unknown): Promise<void> {
  const change = levelUpOf(type, data);
  if (!change) return;
  const db = getSupabaseAdmin();

  const placeholder = levelUpEmail(change, { customerName: null, storeUrl: getStoreUrl() });
  const { data: claimed, error: claimError } = await db
    .from("customer_emails")
    .upsert(
      {
        event_id: eventId,
        kind: "level_up",
        member_id: change.memberId,
        subject: placeholder.subject,
        body_text: placeholder.text,
      },
      { onConflict: "event_id", ignoreDuplicates: true },
    )
    .select("id");
  if (claimError) {
    console.error("level-up email: could not record", eventId, claimError.message);
    return;
  }
  if (!claimed || claimed.length === 0) return;
  const id = (claimed[0] as { id: string }).id;

  const finish = async (fields: Record<string, unknown>) => {
    const { error } = await db
      .from("customer_emails")
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) console.error("level-up email: could not update", id, error.message);
  };

  try {
    const profile = await getMemberProfile(change.memberId);
    if (!profile) return await finish({ status: "skipped", error: "OctaP doesn't know this member." });
    if (!profile.email) return await finish({ status: "skipped", error: "The customer has no email." });

    const email = levelUpEmail(change, { customerName: profile.displayName, storeUrl: getStoreUrl() });
    const result = await sendEmail({ to: profile.email, ...email });
    await finish({
      to_email: profile.email,
      subject: email.subject,
      body_text: email.text,
      status: result.status,
      provider_id: result.status === "sent" ? result.providerId : null,
      error: result.status === "failed" ? result.error : null,
    });
  } catch (error) {
    await finish({ status: "failed", error: error instanceof Error ? error.message : String(error) });
  }
}
