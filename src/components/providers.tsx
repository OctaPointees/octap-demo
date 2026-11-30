"use client";

import type { ReactNode } from "react";

import { AuthProvider } from "@/components/auth/auth-provider";
import { MemberProvider } from "@/components/auth/member-provider";

/**
 * Client-side providers for the whole app.
 * - AuthProvider: OctaP sign-in state (`useAuth`), and it registers the api() token getter.
 * - MemberProvider: the signed-in customer's balance and history (`useMember`).
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <MemberProvider>{children}</MemberProvider>
    </AuthProvider>
  );
}
