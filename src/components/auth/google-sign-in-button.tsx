"use client";

import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";

/**
 * Google's sign-in button, rendered by the OctaP Browser SDK. One click signs the
 * customer in and enrolls them in the store's organization.
 */
export function GoogleSignInButton() {
  const { auth } = useAuth();
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!auth || !element) return;
    auth
      .renderGoogleButton(element, {
        button: { theme: "outline", size: "medium", shape: "pill", text: "signin_with" },
        onError: (e) => setError(e.code === "sign-in-canceled" ? null : e.message),
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [auth]);

  return (
    <div className="flex items-center gap-2">
      {error && (
        <span role="alert" className="max-w-48 truncate text-xs text-destructive" title={error}>
          {error}
        </span>
      )}
      <div ref={ref} className="min-h-8" />
    </div>
  );
}
