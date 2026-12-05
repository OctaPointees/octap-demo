import type { ReactNode } from "react";

import { cn } from "cn";

const TONE = {
  /** ready, confirmed in the customer's favour */
  positive: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  /** the store's own red, for what can be spent */
  brand: "bg-accent text-accent-foreground",
  /** settled or neutral */
  neutral: "bg-muted text-muted-foreground",
  /** failed or expired */
  negative: "bg-destructive/10 text-destructive",
} as const;

export type PillTone = keyof typeof TONE;

/** A small rounded status label, with a leading dot unless `dot` is false. */
export function StatusPill({
  tone,
  dot = true,
  className,
  children,
}: {
  tone: PillTone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}
