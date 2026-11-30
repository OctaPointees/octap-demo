"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { useMyVouchers } from "@/components/rewards/rewards-client";
import { UseVoucherDialog } from "@/components/rewards/use-voucher-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { describeDiscount, type MemberVoucher, type OwnershipStatus } from "@/lib/rewards/types";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

const STATUS: Record<OwnershipStatus, { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  AVAILABLE: { label: "Ready to use", variant: "secondary" },
  RESERVED: { label: "Confirming", variant: "outline" },
  REDEEMED: { label: "Used", variant: "outline" },
  EXPIRED: { label: "Expired", variant: "destructive" },
  CANCELLED: { label: "Cancelled", variant: "outline" },
};

function detail(v: MemberVoucher): string {
  if (v.status === "REDEEMED" && v.redeemedAt) return `Used ${date.format(new Date(v.redeemedAt))}`;
  if (v.status === "RESERVED") return "Waiting for the chain to confirm your claim";
  if (v.status === "CANCELLED") return "Cancelled, points returned";
  if (v.expiresAt) return `${v.status === "EXPIRED" ? "Expired" : "Use by"} ${date.format(new Date(v.expiresAt))}`;
  return `Claimed ${date.format(new Date(v.claimedAt))}`;
}

/** The signed-in member's vouchers, with a Use button on each one that is ready. */
export function MyVouchers() {
  const { status } = useAuth();
  const { vouchers, error, loading, reload } = useMyVouchers();
  const [using, setUsing] = useState<MemberVoucher | null>(null);

  if (status !== "signed-in") return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>My vouchers</CardTitle>
          <CardDescription>Vouchers you bought with points</CardDescription>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void reload()} disabled={loading}>
          <RefreshCw className={loading ? "animate-spin" : undefined} aria-hidden />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
        {!vouchers ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : vouchers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No vouchers yet.{" "}
            <Link href="/rewards" className="underline underline-offset-4">
              Browse rewards
            </Link>
          </p>
        ) : (
          <ul className="divide-y">
            {vouchers.map((v) => {
              const discount = describeDiscount(v.discountType, v.discountValue);
              return (
                <li key={v.ownershipId} className="flex items-center gap-3 py-3 text-sm">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">
                      {v.title}
                      {discount && <span className="font-normal text-muted-foreground"> · {discount}</span>}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      <code className="font-mono">{v.serialCode}</code> · {detail(v)}
                    </span>
                  </div>
                  <Badge variant={STATUS[v.status].variant}>{STATUS[v.status].label}</Badge>
                  {v.status === "AVAILABLE" && (
                    <Button size="sm" onClick={() => setUsing(v)}>
                      Use
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
      <UseVoucherDialog voucher={using} onOpenChange={(open) => !open && setUsing(null)} />
    </Card>
  );
}
