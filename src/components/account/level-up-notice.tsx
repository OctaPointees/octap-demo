"use client";

import Link from "next/link";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { TIER_STYLE, TierBadge } from "@/components/account/tier-style";
import { useMember } from "@/components/auth/member-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { levelUp, tierOf, type LevelCard, type SeenLevel } from "@/lib/membership";
import { cn } from "cn";

const storageKey = (memberId: string) => `octap-demo:seen-level:${memberId}`;
/** Same-tab writes don't fire `storage`, so this one tells the notice to read again. */
const CHANGED = "octap-demo:seen-level";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function parseSeen(raw: string | null): SeenLevel | null {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    if (value && typeof value === "object" && "id" in value && "rank" in value) return value as SeenLevel;
  } catch {
    // an unreadable value counts as never seen
  }
  return null;
}

/** What to remember for this card; `null` while the level's place is unknown. */
function seenOf(card: LevelCard): SeenLevel | null {
  if (!card.level) return { id: "none", rank: -1 };
  return card.level.rank === null ? null : { id: card.level.id, rank: card.level.rank };
}

function remember(memberId: string, seen: SeenLevel) {
  try {
    localStorage.setItem(storageKey(memberId), JSON.stringify(seen));
  } catch {
    // without storage there's nothing to compare next time; the notice just doesn't show
  }
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * Congratulates the customer when they reach a higher membership level. This browser remembers the level
 * the store last showed each customer: OctaP sends no event for a level change, so a move up shows the next
 * time `/api/me` is read (after an order's points are confirmed, or on the next visit). The first visit only
 * remembers the level, and a move down is remembered quietly.
 */
export function LevelUpNotice() {
  const { me } = useMember();
  const memberId = me?.memberId ?? null;
  const card = me?.levelCard ?? null;
  const raw = useSyncExternalStore(
    subscribe,
    () => (memberId ? localStorage.getItem(storageKey(memberId)) : null),
    () => null,
  );
  const seen = parseSeen(raw);
  const reached = levelUp(seen, card);
  const now = card ? seenOf(card) : null;

  // Nothing to announce: remember where the customer is. A move up is remembered when it's dismissed.
  useEffect(() => {
    if (!memberId || !now || reached) return;
    if (seen?.id !== now.id || seen.rank !== now.rank) remember(memberId, now);
  }, [memberId, now, reached, seen]);

  const dismiss = useCallback(() => {
    if (memberId && now) remember(memberId, now);
  }, [memberId, now]);

  if (!reached) return null;
  const tier = tierOf(reached.name);
  return (
    <Dialog open onOpenChange={(open) => !open && dismiss()}>
      <DialogContent className={cn("items-center gap-5 border p-6 text-center sm:max-w-sm", TIER_STYLE[tier].card)}>
        <TierBadge tier={tier} className="mx-auto size-20 [&_svg]:size-10" />
        <div className="flex flex-col gap-1.5">
          <DialogTitle className="font-heading text-2xl font-bold tracking-tight">
            You&apos;re now <span className={TIER_STYLE[tier].name}>{reached.name}</span>
          </DialogTitle>
          <DialogDescription>
            {reached.boost
              ? `Every order now earns ${reached.boost}.`
              : "Thanks for shopping with us. Keep going for the next level."}
          </DialogDescription>
        </div>
        <div className="flex justify-center gap-2">
          <DialogClose asChild>
            <Button variant="outline">Close</Button>
          </DialogClose>
          <Button asChild onClick={dismiss}>
            <Link href="/account">See your level</Link>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
