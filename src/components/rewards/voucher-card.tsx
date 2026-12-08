"use client";

import { CalendarClock, Check, CheckCircle2, Loader2, TicketPercent } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { useClaim, type ClaimStep } from "@/components/rewards/use-claim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "cn";
import { formatPoints } from "@/lib/points";
import { describeDiscount, hasStarted, type CatalogVoucher } from "@/lib/rewards/types";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** The longest a browser timer can wait (about 24.8 days); a later start is checked on the next visit. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Whether claims for the voucher are open, turning true by itself at `startsAt` while the page
 * stays open, so a scheduled card becomes claimable without a reload.
 */
function useHasStarted(voucher: CatalogVoucher): boolean {
  const [started, setStarted] = useState(() => hasStarted(voucher));
  useEffect(() => {
    if (!voucher.startsAt) return;
    const wait = Date.parse(voucher.startsAt) - Date.now();
    if (!Number.isFinite(wait) || wait > MAX_TIMER_MS) return;
    const timer = window.setTimeout(() => setStarted(true), Math.max(0, wait));
    return () => window.clearTimeout(timer);
  }, [voucher.startsAt]);
  return started;
}

const STEP_LABEL: Partial<Record<ClaimStep["kind"], string>> = {
  reserving: "Reserving…",
  signing: "Signing…",
  confirming: "Confirming on-chain…",
};

function validity(v: CatalogVoucher): string | null {
  if (v.validForDays) return `Valid ${v.validForDays} days after you claim it`;
  if (v.expiresAt) return `Valid until ${date.format(new Date(v.expiresAt))}`;
  return null;
}

/** How long the button says "Claimed" after a claim, so it can't be pressed again at once. */
const CLAIMED_MS = 3000;

/** The footer button: full width and flush with the card's edges. */
const FOOTER_BUTTON = "h-12 w-full rounded-none text-sm rounded-b-[1rem]";

/**
 * One catalog voucher with its claim button.
 * `held` is how many of it the member holds, counted like Core's per-member limit
 * (every status except CANCELLED); null while signed out or loading.
 */
export function VoucherCard({
  voucher,
  held,
}: {
  voucher: CatalogVoucher;
  held: number | null;
}) {
  const { status } = useAuth();
  const { step, busy, claim } = useClaim(voucher.id);
  const [claimed, setClaimed] = useState(false);
  const started = useHasStarted(voucher);
  /** When claims open, for a scheduled voucher. */
  const opens = !started && voucher.startsAt ? dateTime.format(new Date(voucher.startsAt)) : null;

  useEffect(() => {
    if (!claimed) return;
    const timer = window.setTimeout(() => setClaimed(false), CLAIMED_MS);
    return () => window.clearTimeout(timer);
  }, [claimed]);

  async function onClaim() {
    if (await claim()) setClaimed(true);
  }
  const discount = describeDiscount(
    voucher.discountType,
    voucher.discountValue,
  );
  const soldOut = voucher.remaining === 0;
  const atLimit =
    voucher.perMemberLimit !== null &&
    held !== null &&
    held >= voucher.perMemberLimit;

  return (
    <Card
      data-voucher-id={voucher.id}
      data-scheduled={opens ? "" : undefined}
      // a scheduled voucher reads as not yet open: dashed edge, muted icon
      className={cn("overflow-hidden rounded-[1rem]", opens && "border-dashed")}
    >
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-lg",
              opens ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary",
            )}
          >
            {opens ? <CalendarClock className="size-5" aria-hidden /> : <TicketPercent className="size-5" aria-hidden />}
          </div>
          <span className="text-right">
            <span className="block font-heading text-2xl font-semibold tabular-nums">
              {formatPoints(voucher.pointsCost)}
            </span>
            <span className="text-xs text-muted-foreground">
              {voucher.pointsCost === 0 ? "free" : "points"}
            </span>
          </span>
        </div>
        {opens && (
          <Badge variant="secondary" className="mt-2 w-fit gap-1">
            <CalendarClock aria-hidden /> Starts {opens}
          </Badge>
        )}
        <CardTitle className="mt-2">{voucher.title}</CardTitle>
        {discount && (
          <p className="text-sm font-medium text-primary">{discount}</p>
        )}
        {voucher.description && (
          <CardDescription className="line-clamp-3">
            {voucher.description}
          </CardDescription>
        )}
      </CardHeader>

      <CardContent className="mt-auto flex flex-wrap gap-2 text-xs text-muted-foreground">
        {validity(voucher) && <span>{validity(voucher)}</span>}
        {voucher.perMemberLimit !== null && (
          <Badge variant={atLimit ? "destructive" : "outline"}>
            Claimed: {held !== null ? `${held}` : "0"} /{" "}
            {voucher.perMemberLimit}
          </Badge>
        )}
        {voucher.remaining !== null && (
          <Badge variant="outline">{voucher.remaining} left</Badge>
        )}
      </CardContent>

      <CardFooter className="flex flex-col items-stretch bg-transparent p-0">
        {opens ? (
          // OctaP refuses a claim before the start, signed in or not: nothing to press yet
          <Button variant="secondary" disabled className={cn(FOOTER_BUTTON, "disabled:opacity-100")}>
            <CalendarClock aria-hidden />
            Opens {opens}
          </Button>
        ) : status === "signed-in" ? (
          // Kept clickable at the limit on purpose: the store shows Core's refusal and why.
          <Button
            onClick={() => void onClaim()}
            disabled={busy || soldOut || claimed}
            className={cn(
              FOOTER_BUTTON,
              claimed &&
                "bg-emerald-600 text-white hover:bg-emerald-600 disabled:opacity-100",
            )}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {claimed && <Check aria-hidden />}
            {claimed
              ? "Claimed"
              : (STEP_LABEL[step.kind] ?? (soldOut ? "Sold out" : "Claim"))}
          </Button>
        ) : (
          <Button variant="ghost" asChild className={FOOTER_BUTTON}>
            <Link href="/account">Sign in to claim</Link>
          </Button>
        )}
        {/* Why a claim was refused or is still pending, and the code once it is the member's. */}
        <ClaimMessage step={step} />
      </CardFooter>
    </Card>
  );
}

function ClaimMessage({ step }: { step: ClaimStep }) {
  if (step.kind === "done") {
    return (
      <p
        className="flex items-center gap-1.5 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400"
        role="status"
      >
        <CheckCircle2 className="size-4" aria-hidden />
        Yours. Code <code className="font-mono">
          {step.claim.serialCode}
        </code>{" "}
        is in My vouchers.
      </p>
    );
  }
  if (step.kind === "pending")
    return (
      <p className="px-4 py-3 text-sm text-muted-foreground" role="status">
        {step.message}
      </p>
    );
  if (step.kind === "error")
    return (
      <p className="px-4 py-3 text-sm text-destructive" role="alert">
        {step.message}
      </p>
    );
  return null;
}
