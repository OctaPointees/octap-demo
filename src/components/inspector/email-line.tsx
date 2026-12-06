"use client";

import { Mail } from "lucide-react";

import type { ActivityEmail } from "@/app/api/activity/route";

const STATUS_LABEL: Record<string, string> = {
  sent: "sent",
  logged: "not sent (no email provider)",
  skipped: "skipped",
  failed: "failed",
  sending: "sending",
};

const STATUS_CLASS: Record<string, string> = {
  sent: "text-emerald-700 dark:text-emerald-400",
  logged: "text-amber-700 dark:text-amber-400",
  skipped: "text-muted-foreground",
  failed: "text-red-700 dark:text-red-400",
  sending: "text-muted-foreground",
};

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** An email the store sent because of a webhook; opens to show its text. */
export function EmailLine({ email }: { email: ActivityEmail }) {
  return (
    <li className="text-[0.7rem]">
      <details>
        <summary className="flex cursor-pointer list-none items-center gap-2 font-mono">
          <Mail className="size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
          <span className="truncate text-foreground">{email.subject}</span>
          <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{clock(email.createdAt)}</span>
        </summary>
        <div className="mt-1.5 space-y-1 rounded-md border bg-muted/30 p-2">
          <p className="font-mono">
            <span className={STATUS_CLASS[email.status] ?? ""}>{STATUS_LABEL[email.status] ?? email.status}</span>
            {email.toEmail && <span className="text-muted-foreground"> · to {email.toEmail}</span>}
          </p>
          {email.error && <p className="text-red-700 dark:text-red-400">{email.error}</p>}
          <pre className="font-sans whitespace-pre-wrap text-muted-foreground">{email.bodyText}</pre>
        </div>
      </details>
    </li>
  );
}
