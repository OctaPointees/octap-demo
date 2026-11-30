"use client";

import { useEffect, useRef, useState } from "react";

import type { ActivityResponse } from "@/app/api/activity/route";
import { useAuth } from "@/components/auth/auth-provider";
import { useMember } from "@/components/auth/member-provider";
import { api, ApiError } from "@/lib/api";

export const ACTIVITY_REFRESH_MS = 3000;

interface ActivityState {
  memberId: string;
  data: ActivityResponse | null;
  error: string | null;
  fetchedAt: number;
}

/** "id:status" for every op, to notice when a status moved between two reads. */
function statusSignature(data: ActivityResponse): string {
  return data.ops.map((op) => `${op.id}:${op.status}`).join("|");
}

/**
 * Polls `/api/activity` every 3 seconds while `enabled` and a customer is signed in.
 * The next read starts only after the previous one ends, so slow answers never pile up.
 * When an op's status moves (say an earn is confirmed), the header balance is
 * refreshed as well.
 */
export function useActivity(enabled: boolean) {
  const { user, expireSession } = useAuth();
  const { refresh: refreshMember } = useMember();
  const memberId = user?.memberId ?? null;
  const [state, setState] = useState<ActivityState | null>(null);
  const lastSignature = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !memberId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        const data = await api.get<ActivityResponse>("/api/activity");
        if (cancelled) return;
        const signature = statusSignature(data);
        if (lastSignature.current !== null && lastSignature.current !== signature) void refreshMember();
        lastSignature.current = signature;
        setState({ memberId, data, error: null, fetchedAt: Date.now() });
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401) {
          expireSession();
          return;
        }
        const message = e instanceof Error ? e.message : String(e);
        setState((prev) => ({
          memberId,
          data: prev?.memberId === memberId ? prev.data : null,
          error: message,
          fetchedAt: Date.now(),
        }));
      }
      if (!cancelled) timer = setTimeout(tick, ACTIVITY_REFRESH_MS);
    };

    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      lastSignature.current = null;
    };
  }, [enabled, memberId, expireSession, refreshMember]);

  const current = state && state.memberId === memberId ? state : null;
  return {
    signedIn: memberId !== null,
    data: current?.data ?? null,
    error: current?.error ?? null,
    fetchedAt: current?.fetchedAt ?? null,
  };
}
