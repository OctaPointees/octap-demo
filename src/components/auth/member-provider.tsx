"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import type { MeResponse } from "@/app/api/me/route";
import { useAuth } from "@/components/auth/auth-provider";
import { api, ApiError } from "@/lib/api";

interface MemberContextValue {
  /** The signed-in customer's balance and history; null while signed out or loading. */
  me: MeResponse | null;
  loading: boolean;
  error: string | null;
  /** Re-reads /api/me, e.g. after an earn or a redemption. */
  refresh: () => Promise<void>;
}

const MemberContext = createContext<MemberContextValue | null>(null);

/** Loads /api/me whenever a customer is signed in. Shared by the header chip and the account page. */
export function MemberProvider({ children }: { children: ReactNode }) {
  const { user, expireSession } = useAuth();
  // results are tagged with the member they belong to, so a sign-out hides them without an effect
  const [result, setResult] = useState<{ memberId: string; me: MeResponse | null; error: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const memberId = user?.memberId ?? null;
  const current = result && result.memberId === memberId ? result : null;
  const me = current?.me ?? null;
  const error = current?.error ?? null;

  const refresh = useCallback(async () => {
    if (!memberId) return;
    setLoading(true);
    try {
      const data = await api.get<MeResponse>("/api/me");
      setResult({ memberId, me: data, error: null });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        expireSession();
        return;
      }
      setResult((prev) => ({
        memberId,
        me: prev?.memberId === memberId ? prev.me : null,
        error: e instanceof Error ? e.message : String(e),
      }));
    } finally {
      setLoading(false);
    }
  }, [memberId, expireSession]);

  useEffect(() => {
    if (memberId) void refresh();
  }, [memberId, refresh]);

  const value = useMemo(() => ({ me, loading, error, refresh }), [me, loading, error, refresh]);
  return <MemberContext.Provider value={value}>{children}</MemberContext.Provider>;
}

export function useMember(): MemberContextValue {
  const ctx = useContext(MemberContext);
  if (!ctx) throw new Error("useMember must be used inside <MemberProvider>");
  return ctx;
}
