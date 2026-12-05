"use client";

import { LogOut, UserRound } from "lucide-react";
import Link from "next/link";

import { SignInButton } from "@/components/auth/sign-in-button";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * SLOT: header account controls (OCT-385): the OctaP sign-in button, or the
 * account link and sign-out once a customer is signed in.
 */
export function HeaderAccountSlot() {
  const { status, signOut, sessionExpired } = useAuth();

  if (status === "unconfigured") return null;
  if (status === "loading") return <Skeleton className="h-8 w-28 rounded-full" />;
  if (status === "signed-out") {
    return (
      <div className="flex items-center gap-2">
        {sessionExpired && (
          <span role="status" className="hidden text-xs text-amber-700 sm:inline">
            Session expired, sign in again
          </span>
        )}
        <SignInButton />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Button asChild variant="outline" size="sm" className="h-8 rounded-full px-3 text-sm">
        <Link href="/account">
          <UserRound aria-hidden />
          Account
        </Link>
      </Button>
      <Button variant="ghost" size="icon-sm" className="size-8 rounded-full" onClick={() => void signOut()} aria-label="Sign out" title="Sign out">
        <LogOut aria-hidden />
      </Button>
    </div>
  );
}
