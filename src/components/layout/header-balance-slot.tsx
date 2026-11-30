"use client";

import { Coins } from "lucide-react";
import Link from "next/link";

import { useMember } from "@/components/auth/member-provider";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPoints } from "@/lib/points";

/**
 * SLOT: header balance chip (OCT-385).
 * Confirmed points, plus a "+N pending" badge while earns are still settling.
 */
export function HeaderBalanceSlot() {
  const { me, loading } = useMember();
  if (!me) return loading ? <Skeleton className="h-7 w-24 rounded-full" /> : null;

  const { confirmedBalance, pendingEarn } = me.balance;
  return (
    <Link
      href="/account"
      className="flex items-center gap-2 rounded-full border px-3 py-1 text-sm transition-colors hover:bg-muted"
      aria-label={`${formatPoints(confirmedBalance)} points${pendingEarn > 0 ? `, ${formatPoints(pendingEarn)} pending` : ""}`}
    >
      <Coins className="size-4 text-amber-600" aria-hidden />
      <span className="font-medium tabular-nums">{formatPoints(confirmedBalance)}</span>
      <span className="text-muted-foreground">pts</span>
      {pendingEarn > 0 && (
        <Badge variant="secondary" className="tabular-nums">
          +{formatPoints(pendingEarn)} pending
        </Badge>
      )}
    </Link>
  );
}
