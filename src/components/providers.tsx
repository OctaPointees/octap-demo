"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { AuthProvider } from "@/components/auth/auth-provider";
import { MemberQueryBridge } from "@/components/auth/member-provider";
import type { PublicOctapEnv } from "@/lib/env.public";
import { makeQueryClient } from "@/lib/query-client";

/**
 * Client-side providers for the whole app.
 * - QueryClientProvider: TanStack Query, which reads and caches the store's `/api/*` data.
 * - AuthProvider: OctaP sign-in state (`useAuth`), and it registers the api() token getter.
 *   `octap` comes from the server per request (null when the organization ID isn't set).
 * - MemberQueryBridge: ends the session on a 401 and clears a customer's data when they sign out.
 */
export function Providers({ octap, children }: { octap: PublicOctapEnv | null; children: ReactNode }) {
  // made once per tab, never during server rendering of another request
  const [queryClient] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider config={octap}>
        <MemberQueryBridge />
        {children}
      </AuthProvider>
    </QueryClientProvider>
  );
}
