import { formatBoost } from "@/lib/membership";

/** A membership level as OctaP's `membership.level.changed` webhook carries it. */
export interface LevelRef {
  id: string;
  name: string;
  /** `10000` is 1x: no extra points. */
  multiplierBps: number;
}

export interface LevelChange {
  memberId: string;
  from: LevelRef | null;
  to: LevelRef;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function levelRef(value: unknown): LevelRef | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const id = str(v.id);
  const name = str(v.name);
  if (!id || !name) return null;
  return { id, name, multiplierBps: typeof v.multiplierBps === "number" ? v.multiplierBps : 10_000 };
}

/**
 * The move up a `membership.level.changed` event reports, or null for anything the store doesn't
 * email about: another event type, a move down, a level removed (`to` is null).
 */
export function levelUpOf(type: string, data: unknown): LevelChange | null {
  if (type !== "membership.level.changed" || !data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const memberId = str(d.organizationEndUserId);
  const to = levelRef(d.to);
  if (d.direction !== "UP" || !memberId || !to) return null;
  return { memberId, from: levelRef(d.from), to };
}

const STORE_NAME = "Thread & Co.";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export interface LevelUpEmail {
  subject: string;
  text: string;
  html: string;
}

/** The congratulations email for a customer who moved up a level. */
export function levelUpEmail(
  change: Pick<LevelChange, "from" | "to">,
  { customerName, storeUrl }: { customerName: string | null; storeUrl: string | null },
): LevelUpEmail {
  const greeting = customerName ? `Hi ${customerName.split(" ")[0]},` : "Hi,";
  const boost = formatBoost(change.to.multiplierBps);
  const moved = change.from
    ? `You moved up from ${change.from.name} to ${change.to.name}.`
    : `You reached ${change.to.name}, your first membership level.`;
  const perk = boost
    ? `From now on, every purchase earns you ${boost}.`
    : "Thank you for shopping with us.";
  const link = storeUrl ? `${storeUrl}/account` : null;

  const text = [
    greeting,
    "",
    `${moved} ${perk}`,
    ...(link ? ["", `See your level and points: ${link}`] : []),
    "",
    `${STORE_NAME}`,
  ].join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f6f4f1;font-family:Arial,Helvetica,sans-serif;color:#1f1d1a">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
<tr><td>
<p style="margin:0 0 8px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#8a8379">${escapeHtml(STORE_NAME)} membership</p>
<h1 style="margin:0 0 16px;font-size:24px">Welcome to ${escapeHtml(change.to.name)}</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${escapeHtml(greeting)}</p>
<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${escapeHtml(moved)} ${escapeHtml(perk)}</p>
${link ? `<p style="margin:24px 0 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#1f1d1a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:14px">See your level</a></p>` : ""}
</td></tr>
</table>
</body></html>`;

  return { subject: `You're now ${change.to.name} at ${STORE_NAME}`, text, html };
}
