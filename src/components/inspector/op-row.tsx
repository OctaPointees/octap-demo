"use client";

import { ChevronRight, Webhook } from "lucide-react";
import { useState } from "react";

import type { ActivityOp, ActivityWebhook } from "@/app/api/activity/route";
import { StatusBadge } from "@/components/inspector/status-badge";

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** "+2.4s" between the call and a webhook about it. */
function delay(fromIso: string, toIso: string): string {
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  return ms < 60_000 ? `+${(ms / 1000).toFixed(1)}s` : `+${Math.round(ms / 60_000)}m`;
}

function short(id: string | null): string | null {
  if (!id) return null;
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

function isEmpty(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === "object" && Object.keys(value as Record<string, unknown>).length === 0)
  );
}

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  if (isEmpty(value)) return null;
  return (
    <div className="space-y-1">
      <div className="text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">{label}</div>
      <pre className="max-h-48 overflow-auto rounded-md bg-muted/60 p-2 font-mono text-[0.7rem] leading-relaxed break-all whitespace-pre-wrap">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

export function WebhookLine({ hook, since }: { hook: ActivityWebhook; since?: string }) {
  return (
    <li className="flex items-center gap-2 font-mono text-[0.7rem]">
      <Webhook className="size-3 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden />
      <span className="truncate text-foreground">{hook.type}</span>
      <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
        {since ? delay(since, hook.receivedAt) : clock(hook.receivedAt)}
      </span>
    </li>
  );
}

/** One OctaP call: method, status, idempotency key, ids, and the webhooks about it. */
export function OpRow({ op }: { op: ActivityOp }) {
  const [open, setOpen] = useState(false);
  const ids = [
    op.transactionId && { label: "tx", value: op.transactionId },
    op.voucherOwnershipId && { label: "voucher", value: op.voucherOwnershipId },
    op.orderId && { label: "order", value: op.orderId },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <li className="border-b last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-muted/40"
      >
        <span className="flex items-center gap-2">
          <ChevronRight
            className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
            aria-hidden
          />
          <span className="truncate font-mono text-[0.8rem] font-medium">{op.method}</span>
          <StatusBadge status={op.status} className="ml-auto shrink-0" />
        </span>
        <span className="flex items-center gap-2 pl-5.5 font-mono text-[0.7rem] text-muted-foreground">
          <span className="truncate" title={op.idempotencyKey}>
            key {op.idempotencyKey}
          </span>
          <span className="ml-auto shrink-0 tabular-nums">{clock(op.createdAt)}</span>
        </span>
      </button>
      {op.webhooks.length > 0 && (
        <ul className="-mt-1.5 space-y-1 px-4 pb-3 pl-9.5" aria-label="Webhooks for this call">
          {op.webhooks.map((hook) => (
            <WebhookLine key={hook.eventId} hook={hook} since={op.createdAt} />
          ))}
        </ul>
      )}

      {open && (
        <div className="space-y-3 px-4 pb-4 pl-9.5">
          {ids.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono text-[0.7rem]">
              {ids.map(({ label, value }) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="truncate" title={value}>
                    {short(value)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <JsonBlock label="Request" value={op.request} />
          <JsonBlock label="Response" value={op.response} />
          <JsonBlock label="Error" value={op.error} />
          {op.webhooks.map((hook) => (
            <JsonBlock key={hook.eventId} label={`Webhook ${hook.type} · ${hook.eventId}`} value={hook.data} />
          ))}
        </div>
      )}
    </li>
  );
}
