"use client";

import { errorText, useMyVouchers, useVoucherCatalog } from "@/components/rewards/rewards-client";
import { VoucherCard } from "@/components/rewards/voucher-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";

/** The organization's claimable vouchers. Browsing needs no sign-in; claiming does. */
export function RewardsCatalog() {
  const catalog = useVoucherCatalog();
  const mine = useMyVouchers();
  const vouchers = catalog.data ?? null;
  // a failed re-read keeps the vouchers on screen; the error shows only when there is nothing to show
  const error = !vouchers && catalog.error ? errorText(catalog.error) : null;

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load vouchers</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!vouchers) {
    return (
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (vouchers.length === 0) {
    return <p className="text-sm text-muted-foreground">No vouchers are on offer right now. Check back soon.</p>;
  }

  const heldCount = (voucherId: string) =>
    mine.vouchers ? mine.vouchers.filter((v) => v.voucherId === voucherId && v.status !== "CANCELLED").length : null;

  return (
    <section aria-label="Vouchers" className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {vouchers.map((v) => (
        <VoucherCard key={v.id} voucher={v} held={heldCount(v.id)} />
      ))}
    </section>
  );
}
