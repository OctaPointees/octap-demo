"use client";

import { useEffect, useState } from "react";

import type { CatalogResponse } from "@/app/api/vouchers/route";
import { errorText, onRewardsChanged, useMyVouchers } from "@/components/rewards/rewards-client";
import { VoucherCard } from "@/components/rewards/voucher-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import type { CatalogVoucher } from "@/lib/rewards/types";

/** The organization's claimable vouchers. Browsing needs no sign-in; claiming does. */
export function RewardsCatalog() {
  const [vouchers, setVouchers] = useState<CatalogVoucher[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mine = useMyVouchers();

  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .get<CatalogResponse>("/api/vouchers", { anonymous: true })
        .then((data) => {
          if (!active) return;
          setVouchers(data.vouchers);
          setError(null);
        })
        .catch((e: unknown) => {
          if (active) setError(errorText(e));
        });
    void load();
    // supply ("n left") changes after every claim
    const off = onRewardsChanged(() => void load());
    return () => {
      active = false;
      off();
    };
  }, []);

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load rewards</AlertTitle>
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
