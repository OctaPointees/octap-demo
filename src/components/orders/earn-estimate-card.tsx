"use client";

import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";

import { useMember } from "@/components/auth/member-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import {
  earnMultiplierBps,
  estimateEarn,
  formatEarnPercent,
  formatMultiplier,
  MAX_MULTIPLIER_BPS,
  type EarnRate,
} from "@/lib/orders/earn-estimate";
import type { OrderView } from "@/lib/orders/types";
import { formatPoints } from "@/lib/points";
import { queryKeys } from "@/lib/query-client";

/**
 * About how many points this order earns once it is paid. It follows the order: a voucher or
 * points lower the goods total, and with it the estimate. A live campaign and the customer's
 * membership level raise it, their extras added as OctaP adds them. Hidden if the rate can't be
 * read; without the level (it couldn't be read) the estimate leaves its boost out.
 */
export function EarnEstimateCard({ order }: { order: OrderView }) {
  const rate = useQuery({
    queryKey: queryKeys.earnRate(),
    queryFn: () => api.get<EarnRate>("/api/earn-rate", { anonymous: true }),
    // the program's rules change rarely
    staleTime: 5 * 60_000,
  });

  const member = useMember();

  if (rate.isError) return null;

  // wait for the customer's level too, so the number doesn't jump once it arrives
  const ready = rate.data && (member.me || member.error);
  const level = member.me?.level && member.me.level.multiplierBps > 10_000 ? member.me.level : null;
  const points = ready && rate.data ? estimateEarn(order.totalPaidMinor, rate.data, level) : null;
  const multiplier = rate.data ? earnMultiplierBps(rate.data, level) : null;
  const discounted = order.totalPaidMinor < order.subtotalMinor;

  return (
    <section
      aria-labelledby="earn-estimate"
      className="flex flex-col gap-3 overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-accent via-card to-card p-6"
    >
      <h2
        id="earn-estimate"
        className="flex items-center gap-2 text-xs font-semibold tracking-wide text-accent-foreground uppercase"
      >
        <Sparkles className="size-4" aria-hidden /> Points you&apos;ll earn
      </h2>

      {!rate.data || points === null ? (
        <Skeleton className="h-10 w-40" />
      ) : (
        <>
          <p className="flex items-baseline gap-2">
            <span className="font-heading text-4xl font-bold tracking-tight tabular-nums">
              +{formatPoints(points)}
            </span>
            <span className="text-muted-foreground">points</span>
          </p>
          <p className="text-sm text-muted-foreground">
            {points === 0 ? (
              "Discounts cover the whole goods total, so this order earns no points."
            ) : (
              <>
                About {formatEarnPercent(rate.data.earnBps)} of{" "}
                <span className="font-medium text-foreground tabular-nums">{formatVnd(order.totalPaidMinor)}</span>
                {discounted ? ", the goods total after discounts" : ", the goods total"}. Shipping earns none. They
                arrive once the payment succeeds.
              </>
            )}
          </p>
          {(rate.data.campaign || level) && points > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {rate.data.campaign && (
                <span className="rounded-full bg-accent px-2.5 py-0.5 font-medium text-accent-foreground">
                  {formatMultiplier(rate.data.campaign.multiplierBps)} {rate.data.campaign.name}
                </span>
              )}
              {level && (
                <span className="rounded-full bg-accent px-2.5 py-0.5 font-medium text-accent-foreground">
                  {formatMultiplier(level.multiplierBps)} {level.name} level
                </span>
              )}
              {rate.data.campaign && level && multiplier !== null && (
                <span className="text-muted-foreground">
                  {formatMultiplier(multiplier)} in all
                  {multiplier === MAX_MULTIPLIER_BPS && ", the most an earn gets"}
                </span>
              )}
            </div>
          )}
          {discounted && points > 0 && (
            <p className="text-xs text-muted-foreground">
              Pay the full {formatVnd(order.subtotalMinor)} to earn{" "}
              {formatPoints(estimateEarn(order.subtotalMinor, rate.data, level))} instead.
            </p>
          )}
        </>
      )}
    </section>
  );
}
