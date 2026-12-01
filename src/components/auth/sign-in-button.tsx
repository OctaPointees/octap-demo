"use client";

import { OctapAuthError } from "@octap/browser-sdk";
import { LogIn } from "lucide-react";
import { useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";

function messageFor(error: unknown): string | null {
  if (error instanceof OctapAuthError) {
    if (error.code === "sign-in-canceled") return null;
    if (error.code === "popup-blocked") return "Your browser blocked the sign-in window. Allow pop-ups and try again.";
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Opens OctaP's sign-in page in a popup (`@octap/browser-sdk` 0.2). One click signs the
 * customer in with Google and enrolls them in the store's organization. `signIn()` must
 * run inside the click handler, or the browser blocks the popup.
 */
export function SignInButton({ size = "sm" }: { size?: "sm" | "default" }) {
  const { auth } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    if (!auth) return;
    setError(null);
    setPending(true);
    try {
      await auth.signIn();
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error && (
        <span role="alert" className="max-w-56 truncate text-xs text-destructive" title={error}>
          {error}
        </span>
      )}
      <Button size={size} onClick={() => void signIn()} disabled={!auth || pending}>
        <LogIn aria-hidden />
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </div>
  );
}
