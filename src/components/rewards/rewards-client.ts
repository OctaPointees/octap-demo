"use client";

import { useCallback, useEffect, useState } from "react";

import type { MyVouchersResponse } from "@/app/api/vouchers/mine/route";
import { useAuth } from "@/components/auth/auth-provider";
import { api, ApiError } from "@/lib/api";
import type { ClaimView, MemberVoucher } from "@/lib/rewards/types";

const CHANGED = "octap:rewards-changed";

/** Tells every rewards view on the page (catalog, My vouchers) to reload. */
export function notifyRewardsChanged(): void {
  window.dispatchEvent(new Event(CHANGED));
}

/** Calls `listener` after every claim or use on the page; returns the unsubscribe. */
export function onRewardsChanged(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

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

/** The signed-in member's vouchers; reloads after any claim or use on the page. */
export function useMyVouchers() {
  const { user, expireSession } = useAuth();
  const memberId = user?.memberId ?? null;
  const [state, setState] = useState<{ memberId: string; vouchers: MemberVoucher[] | null; error: string | null } | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const current = state && state.memberId === memberId ? state : null;

  const reload = useCallback(async () => {
    if (!memberId) return;
    setLoading(true);
    try {
      const data = await api.get<MyVouchersResponse>("/api/vouchers/mine");
      setState({ memberId, vouchers: data.vouchers, error: null });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        expireSession();
        return;
      }
      setState((prev) => ({
        memberId,
        vouchers: prev?.memberId === memberId ? prev.vouchers : null,
        error: errorText(error),
      }));
    } finally {
      setLoading(false);
    }
  }, [memberId, expireSession]);

  useEffect(() => {
    if (!memberId) return;
    void reload();
    return onRewardsChanged(() => void reload());
  }, [memberId, reload]);

  return { vouchers: current?.vouchers ?? null, error: current?.error ?? null, loading, reload };
}
