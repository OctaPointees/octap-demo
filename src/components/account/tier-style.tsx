import { Crown, Gem, Medal } from "lucide-react";

import type { Tier } from "@/lib/membership";
import { cn } from "cn";

/** Each tier's look. The classes are written out whole so Tailwind keeps them. */
export const TIER_STYLE: Record<
  Tier,
  { card: string; badge: string; name: string; chip: string; bar: string; icon: typeof Crown }
> = {
  plain: {
    card: "border-border bg-card",
    badge: "bg-muted text-muted-foreground",
    name: "text-foreground",
    chip: "bg-muted text-muted-foreground",
    bar: "bg-primary",
    icon: Medal,
  },
  bronze: {
    card: "border-orange-300/70 bg-gradient-to-br from-orange-50/80 to-card dark:border-orange-900 dark:from-orange-950/40",
    badge: "bg-gradient-to-br from-orange-300 via-amber-600 to-orange-800 text-white shadow-sm",
    name: "text-orange-800 dark:text-orange-300",
    chip: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
    bar: "bg-gradient-to-r from-orange-400 to-amber-700",
    icon: Medal,
  },
  silver: {
    card: "border-slate-300 bg-gradient-to-br from-slate-100/80 to-card dark:border-slate-700 dark:from-slate-800/40",
    badge: "bg-gradient-to-br from-slate-200 via-slate-400 to-slate-500 text-white shadow-sm",
    name: "text-slate-600 dark:text-slate-300",
    chip: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
    bar: "bg-gradient-to-r from-slate-300 to-slate-500",
    icon: Medal,
  },
  gold: {
    card: "border-amber-300 bg-gradient-to-br from-amber-50 via-yellow-50/60 to-card dark:border-amber-800 dark:from-amber-950/50 dark:via-yellow-950/20",
    badge: "bg-gradient-to-br from-yellow-200 via-amber-400 to-amber-600 text-amber-950 shadow-sm shadow-amber-500/30",
    name: "text-amber-700 dark:text-amber-300",
    chip: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
    bar: "bg-gradient-to-r from-yellow-300 via-amber-400 to-amber-600",
    icon: Crown,
  },
  platinum: {
    card: "border-cyan-200 bg-gradient-to-br from-cyan-50/70 via-slate-50 to-card dark:border-cyan-900 dark:from-cyan-950/40",
    badge: "bg-gradient-to-br from-white via-cyan-100 to-slate-400 text-slate-800 shadow-sm",
    name: "text-cyan-800 dark:text-cyan-200",
    chip: "bg-cyan-100 text-cyan-900 dark:bg-cyan-950 dark:text-cyan-200",
    bar: "bg-gradient-to-r from-cyan-200 to-slate-400",
    icon: Crown,
  },
  diamond: {
    card: "border-sky-300 bg-gradient-to-br from-sky-50 via-violet-50/60 to-card dark:border-sky-800 dark:from-sky-950/50 dark:via-violet-950/20",
    badge: "bg-gradient-to-br from-sky-300 via-indigo-400 to-violet-500 text-white shadow-sm shadow-sky-500/30",
    name: "text-sky-700 dark:text-sky-300",
    chip: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
    bar: "bg-gradient-to-r from-sky-300 via-indigo-400 to-violet-500",
    icon: Gem,
  },
};

/** A round metallic badge with the tier's icon, as on the account page's level card and the header's account button. */
export function TierBadge({ tier, className }: { tier: Tier; className?: string }) {
  const { badge, icon: Icon } = TIER_STYLE[tier];
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full", badge, className)}>
      <Icon aria-hidden />
    </span>
  );
}
