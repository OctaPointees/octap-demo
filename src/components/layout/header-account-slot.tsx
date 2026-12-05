"use client";

import { LogOut, UserRound } from "lucide-react";
import Link from "next/link";

import { LevelUpNotice } from "@/components/account/level-up-notice";
import { TierBadge } from "@/components/account/tier-style";
import { SignInButton } from "@/components/auth/sign-in-button";
import { useAuth } from "@/components/auth/auth-provider";
import { useMember } from "@/components/auth/member-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tierOf } from "@/lib/membership";

/**
 * SLOT: header account controls (OCT-385): the OctaP sign-in button, or the
 * account link and sign-out once a customer is signed in. The account link wears the customer's
 * tier badge (gold, silver, …) when their level is named after one.
 */
export function HeaderAccountSlot() {
  const { status, signOut, sessionExpired } = useAuth();
  const { me } = useMember();
  const level = me?.level ?? null;
  const tier = level ? tierOf(level.name) : "plain";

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
      <LevelUpNotice />
      <Button asChild variant="outline" size="sm" className="h-8 rounded-full px-3 text-sm">
        <Link href="/account" aria-label={level ? `Account, ${level.name} level` : undefined} title={level?.name}>
          {tier === "plain" ? (
            <UserRound aria-hidden />
          ) : (
            <TierBadge tier={tier} className="-ml-1.5 size-6 [&_svg]:size-3.5" />
          )}
          Account
        </Link>
      </Button>
      <Button variant="ghost" size="icon-sm" className="size-8 rounded-full" onClick={() => void signOut()} aria-label="Sign out" title="Sign out">
        <LogOut aria-hidden />
      </Button>
    </div>
  );
}
