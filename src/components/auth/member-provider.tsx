"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";

import type { MeResponse } from "@/app/api/me/route";
import { useAuth } from "@/components/auth/auth-provider";
import { api, ApiError } from "@/lib/api";
import { queryErrorText, queryKeys } from "@/lib/query-client";

/**
 * The signed-in customer's balance and latest history from `/api/me`, read once and shared by
 * the header chip and the account page. Null while signed out or before the first read.
 */
export function useMember() {
  const { user } = useAuth();
  const memberId = user?.memberId ?? null;
  // while OctaP's level worker lags behind the points (levelCard.updating), read again every few
  // seconds, for a minute at most, so the level card and the level-up notice catch up on their own
  const updatingReads = useRef(0);
  const query = useQuery({
    queryKey: queryKeys.me(memberId ?? ""),
    queryFn: () => api.get<MeResponse>("/api/me"),
    enabled: memberId !== null,
    refetchInterval: (q) => {
      if (!q.state.data?.levelCard?.updating) {
        updatingReads.current = 0;
        return false;
      }
      updatingReads.current += 1;
      return updatingReads.current <= LEVEL_UPDATING_MAX_READS ? LEVEL_UPDATING_POLL_MS : false;
    },
  });
  const { refetch } = query;
  const refresh = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return {
    me: memberId ? (query.data ?? null) : null,
    loading: query.isFetching,
    error: query.error ? queryErrorText(query.error) : null,
    /** Reads /api/me again now. */
    refresh,
  };
}

/** How long OctaP's level worker takes, with room, before the level is read again. */
const LEVEL_CHECK_DELAY_MS = 5_000;

/** While the level lags behind the points: read every 3 seconds, at most 20 times (a minute). */
const LEVEL_UPDATING_POLL_MS = 3_000;
const LEVEL_UPDATING_MAX_READS = 20;

/**
 * Marks what an earn, a redemption, a refund or a claim changes as out of date: the balance, the
 * orders and the customer's vouchers. Whatever is on screen reads again; the rest on its next use.
 * The balance is read once more a few seconds later: OctaP moves the customer's membership level in a
 * worker after an earn or a refund, so the first read can still show the old level.
 */
export function useRefreshMember() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const memberId = user?.memberId ?? null;
  return useCallback(async () => {
    if (!memberId) return;
    setTimeout(() => void queryClient.invalidateQueries({ queryKey: queryKeys.me(memberId) }), LEVEL_CHECK_DELAY_MS);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.me(memberId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.orders(memberId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.myVouchers(memberId) }),
    ]);
  }, [memberId, queryClient]);
}

/**
 * Keeps the query cache in step with sign-in, with no UI of its own:
 * - a 401 from any read means the server refused the token, so the session ends with the notice;
 * - signing out, or in as someone else, drops the previous customer's data from the cache.
 */
export function MemberQueryBridge() {
  const { user, expireSession } = useAuth();
  const queryClient = useQueryClient();
  const memberId = user?.memberId ?? null;

  useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" || event.action.type !== "error") return;
        if (event.action.error instanceof ApiError && event.action.error.status === 401) expireSession();
      }),
    [queryClient, expireSession],
  );

  const lastMemberId = useRef(memberId);
  useEffect(() => {
    const previous = lastMemberId.current;
    if (previous && previous !== memberId) queryClient.removeQueries({ queryKey: queryKeys.member(previous) });
    lastMemberId.current = memberId;
  }, [memberId, queryClient]);

  return null;
}
