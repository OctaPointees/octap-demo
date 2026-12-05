import type { ReactNode } from "react";

import { TIER_STYLE, TierBadge } from "@/components/account/tier-style";
import type { LevelCard as LevelCardData } from "@/lib/membership";
import { tierOf } from "@/lib/membership";
import { cn } from "cn";

function Chip({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", className)}>
      {children}
    </span>
  );
}

/** The customer's membership level in its tier's colour, its extra points, and how far the next level is. */
export function LevelCard({ card }: { card: LevelCardData }) {
  const { level, progress } = card;
  const next = progress?.next ?? null;
  const tier = TIER_STYLE[level ? tierOf(level.name) : "plain"];
  const nextTier = next ? TIER_STYLE[tierOf(next.name)] : null;
  return (
    <section className={cn("flex flex-col gap-4 rounded-xl border p-5", tier.card)} aria-labelledby="level-title">
      <div className="flex flex-wrap items-center gap-4">
        <TierBadge tier={level ? tierOf(level.name) : "plain"} className="size-12 [&_svg]:size-6" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm text-muted-foreground">Membership level</span>
          <h2 id="level-title" className={cn("font-heading text-2xl font-bold tracking-tight", tier.name)}>
            {level?.name ?? (card.updating ? "Updating…" : "No level yet")}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {level?.setByStore && <Chip className="bg-muted text-muted-foreground">Set by the store</Chip>}
          {level?.boost && <Chip className={tier.chip}>{level.boost}</Chip>}
        </div>
      </div>

      {card.updating && (
        <p className="text-sm text-muted-foreground" role="status">
          Your latest points reach a new level. OctaP is moving you up, which takes a few seconds.
        </p>
      )}

      {progress && (
        <div className="flex flex-col gap-2">
          {next && nextTier ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                <span>
                  <span className="font-semibold">{next.remaining}</span> more to reach{" "}
                  <span className={cn("font-semibold", nextTier.name)}>{next.name}</span>
                  {next.boost && <span className="text-muted-foreground"> ({next.boost})</span>}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {progress.total} / {next.target}
                </span>
              </div>
              <div
                className="h-2.5 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label={`Progress to ${next.name}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={next.percent}
              >
                <div
                  className={cn("h-full rounded-full transition-[width]", nextTier.bar)}
                  style={{ width: `${next.percent}%` }}
                />
              </div>
            </>
          ) : (
            <p className="text-sm">
              You&apos;re at the highest level, with <span className="font-semibold">{progress.total}</span> so far.
            </p>
          )}
          {(progress.window || progress.review) && (
            <p className="text-xs text-muted-foreground">
              {[progress.window, progress.review].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
