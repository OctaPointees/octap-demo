"use client";

import { CheckCircle2, Loader2, TicketPercent } from "lucide-react";
import Link from "next/link";

import { useAuth } from "@/components/auth/auth-provider";
import { useClaim, type ClaimStep } from "@/components/rewards/use-claim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPoints } from "@/lib/points";
import { describeDiscount, type CatalogVoucher } from "@/lib/rewards/types";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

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

/**
 * One catalog voucher with its claim button.
 * `held` is how many of it the member holds, counted like Core's per-member limit
 * (every status except CANCELLED); null while signed out or loading.
 */
export function VoucherCard({ voucher, held }: { voucher: CatalogVoucher; held: number | null }) {
  const { status } = useAuth();
  const { step, busy, claim } = useClaim(voucher.id);
  const discount = describeDiscount(voucher.discountType, voucher.discountValue);
  const soldOut = voucher.remaining === 0;
  const atLimit = voucher.perMemberLimit !== null && held !== null && held >= voucher.perMemberLimit;

  return (
    <Card data-voucher-id={voucher.id}>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <TicketPercent className="size-5" aria-hidden />
          </div>
          <span className="text-right">
            <span className="block font-heading text-2xl font-semibold tabular-nums">
              {formatPoints(voucher.pointsCost)}
            </span>
            <span className="text-xs text-muted-foreground">{voucher.pointsCost === 0 ? "free" : "points"}</span>
          </span>
        </div>
        <CardTitle className="mt-2">{voucher.title}</CardTitle>
        {discount && <p className="text-sm font-medium text-primary">{discount}</p>}
        {voucher.description && <CardDescription className="line-clamp-3">{voucher.description}</CardDescription>}
      </CardHeader>

      <CardContent className="mt-auto flex flex-wrap gap-2 text-xs text-muted-foreground">
        {validity(voucher) && <span>{validity(voucher)}</span>}
        {voucher.perMemberLimit !== null && (
          <Badge variant={atLimit ? "destructive" : "outline"}>
            Limit {voucher.perMemberLimit} per member{held !== null ? ` · you have ${held}` : ""}
          </Badge>
        )}
        {voucher.remaining !== null && <Badge variant="outline">{voucher.remaining} left</Badge>}
      </CardContent>

      <CardFooter className="flex flex-col items-stretch gap-2">
        {status === "signed-in" ? (
          // Kept clickable at the limit on purpose: the store shows Core's refusal and why.
          <Button onClick={() => void claim()} disabled={busy || soldOut}>
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {STEP_LABEL[step.kind] ?? (soldOut ? "Sold out" : "Claim")}
          </Button>
        ) : (
          <Button variant="outline" asChild>
            <Link href="/account">Sign in to claim</Link>
          </Button>
        )}
        <ClaimMessage step={step} />
      </CardFooter>
    </Card>
  );
}

function ClaimMessage({ step }: { step: ClaimStep }) {
  if (step.kind === "done") {
    return (
      <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400" role="status">
        <CheckCircle2 className="size-4" aria-hidden />
        Yours. Code <code className="font-mono">{step.claim.serialCode}</code> is in My vouchers.
      </p>
    );
  }
  if (step.kind === "pending") return <p className="text-sm text-muted-foreground" role="status">{step.message}</p>;
  if (step.kind === "error") return <p className="text-sm text-destructive" role="alert">{step.message}</p>;
  return null;
}
