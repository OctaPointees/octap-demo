"use client";

import type { ReactNode } from "react";

/**
 * Client-side providers for the whole app. OCT-385 wraps `children` in the OctaP
 * auth provider here (and calls `setTokenGetter` from `@/lib/api`).
 */
export function Providers({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
