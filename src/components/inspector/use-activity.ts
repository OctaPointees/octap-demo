"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { ActivityResponse } from "@/app/api/activity/route";
import { useAuth } from "@/components/auth/auth-provider";
import { useRefreshMember } from "@/components/auth/member-provider";
import { api } from "@/lib/api";
import { queryErrorText, queryKeys } from "@/lib/query-client";

export const ACTIVITY_REFRESH_MS = 3000;

/** "id:status" for every op, to notice when a status moved between two reads. */
function statusSignature(data: ActivityResponse): string {
  return data.ops.map((op) => `${op.id}:${op.status}`).join("|");
}

/**
 * Polls `/api/activity` every 3 seconds while `enabled` and a customer is signed in.
 * TanStack Query never starts a read while one is still running, so slow answers never pile up.
 * When an op's status moves (say an earn is confirmed), the balance, orders and vouchers are
 * refreshed as well.
 */
export function useActivity(enabled: boolean) {
  const { user } = useAuth();
  const refreshMember = useRefreshMember();
  const memberId = user?.memberId ?? null;
  const query = useQuery({
    queryKey: queryKeys.activity(memberId ?? ""),
    queryFn: () => api.get<ActivityResponse>("/api/activity"),
    enabled: enabled && memberId !== null,
    // the drawer shows live state: read on open, then on every tick
    staleTime: 0,
    refetchInterval: ACTIVITY_REFRESH_MS,
  });

  const signature = query.data ? statusSignature(query.data) : null;
  const lastSignature = useRef<string | null>(null);
  useEffect(() => {
    if (signature === null) return;
    if (lastSignature.current !== null && lastSignature.current !== signature) void refreshMember();
    lastSignature.current = signature;
  }, [signature, refreshMember]);

  const fetchedAt = Math.max(query.dataUpdatedAt, query.errorUpdatedAt);
  return {
    signedIn: memberId !== null,
    data: memberId ? (query.data ?? null) : null,
    error: query.error ? queryErrorText(query.error) : null,
    fetchedAt: memberId && fetchedAt > 0 ? fetchedAt : null,
  };
}
