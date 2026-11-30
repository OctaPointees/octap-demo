import { cn } from "cn";

import type { OctapOpStatus } from "@/lib/octap/status";

const TONE: Record<OctapOpStatus, string> = {
  PENDING: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200",
  RESERVED: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200",
  CONFIRMED:
    "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200",
  AVAILABLE:
    "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200",
  REDEEMED: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-200",
  FAILED: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  REVERSED: "border-border bg-muted text-muted-foreground",
  EXPIRED: "border-border bg-muted text-muted-foreground",
  CANCELLED: "border-border bg-muted text-muted-foreground",
};

const OPEN = new Set<OctapOpStatus>(["PENDING", "RESERVED"]);

/** An op status as a pill; open statuses carry a pulsing dot. */
export function StatusBadge({ status, className }: { status: OctapOpStatus | null; className?: string }) {
  if (!status) {
    return (
      <span className={cn("rounded-full border px-2 py-0.5 font-mono text-[0.65rem] text-muted-foreground", className)}>
        NO STATUS
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[0.65rem] font-medium tracking-wide transition-colors duration-500",
        TONE[status],
        className,
      )}
    >
      {OPEN.has(status) && (
        <span className="relative flex size-1.5" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60" />
          <span className="relative inline-flex size-1.5 rounded-full bg-current" />
        </span>
      )}
      {status}
    </span>
  );
}
