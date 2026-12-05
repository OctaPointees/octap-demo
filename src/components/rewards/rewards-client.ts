"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import type { MyVouchersResponse } from "@/app/api/vouchers/mine/route";
import type { CatalogResponse } from "@/app/api/vouchers/route";
import { useAuth } from "@/components/auth/auth-provider";
import { useRefreshMember } from "@/components/auth/member-provider";
import { api, ApiError } from "@/lib/api";
import { queryKeys } from "@/lib/query-client";
import type { ClaimView } from "@/lib/rewards/types";

/** The shopper-facing message from a failed `/api/*` call. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

export function errorCode(error: unknown): string | null {
  if (error instanceof ApiError && error.body && typeof error.body === "object") {
    const code = (error.body as { error?: unknown }).error;
    return typeof code === "string" ? code : null;
  }
  return null;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Follows a claim until the chain settles it (anything but RESERVED). Returns the last state
 * read, which is still RESERVED if it didn't settle within `timeoutMs`.
 */
export async function waitForClaim(ownershipId: string, timeoutMs = 60_000): Promise<ClaimView | null> {
  const until = Date.now() + timeoutMs;
  let last: ClaimView | null = null;
  while (Date.now() < until) {
    try {
      last = await api.get<ClaimView>(`/api/claims/${ownershipId}`);
      if (last.status !== "RESERVED") return last;
    } catch (error) {
      if (error instanceof ApiError && error.status < 500 && error.status !== 429) throw error;
      // a transient failure: keep following
    }
    await wait(1500);
  }
  return last;
}

/** The signed-in member's vouchers. Claims and uses mark them out of date, so they read again. */
export function useMyVouchers() {
  const { user } = useAuth();
  const memberId = user?.memberId ?? null;
  const query = useQuery({
    queryKey: queryKeys.myVouchers(memberId ?? ""),
    queryFn: () => api.get<MyVouchersResponse>("/api/vouchers/mine").then((data) => data.vouchers),
    enabled: memberId !== null,
  });
  const { refetch } = query;
  const reload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return {
    vouchers: memberId ? (query.data ?? null) : null,
    error: query.error ? errorText(query.error) : null,
    loading: query.isFetching,
    reload,
  };
}

/** The organization's claimable vouchers. Browsing needs no sign-in. */
export function useVoucherCatalog() {
  return useQuery({
    queryKey: queryKeys.voucherCatalog(),
    queryFn: () => api.get<CatalogResponse>("/api/vouchers", { anonymous: true }).then((data) => data.vouchers),
  });
}

/**
 * Marks what a claim changes as out of date: the catalog's supply ("n left"), the customer's
 * vouchers and their balance.
 */
export function useRefreshRewards() {
  const queryClient = useQueryClient();
  const refreshMember = useRefreshMember();
  return useCallback(async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.voucherCatalog() }), refreshMember()]);
  }, [queryClient, refreshMember]);
}
