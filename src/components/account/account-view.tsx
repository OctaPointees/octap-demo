"use client";

import type { LoyaltyTransactionDto } from "@octap/sdk";
import { RefreshCw } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { useMember } from "@/components/auth/member-provider";
import { MyVouchers } from "@/components/rewards/my-vouchers";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPoints } from "@/lib/points";

const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

const TYPE_LABEL: Record<LoyaltyTransactionDto["transactionType"], string> = {
  EARN: "Earned",
  REDEEM: "Redeemed",
  REVERSAL: "Reversed",
  TRANSFER: "Transfer",
  EXPIRY: "Expired",
  ADJUSTMENT: "Adjustment",
};

function signedPoints(tx: LoyaltyTransactionDto): string {
  const amount = tx.pointsAmount ?? tx.estimatedPoints;
  if (amount === null || amount === undefined) return "—";
  const outgoing = tx.transactionType === "REDEEM" || tx.transactionType === "EXPIRY";
  return `${outgoing ? "−" : "+"}${formatPoints(Math.abs(amount))}`;
}

function statusVariant(status: LoyaltyTransactionDto["status"]) {
  if (status === "CONFIRMED") return "secondary" as const;
  if (status === "FAILED") return "destructive" as const;
  return "outline" as const;
}

export function AccountView() {
  const { status } = useAuth();
  const { me, loading, error, refresh } = useMember();

  if (status === "unconfigured") {
    return (
      <Alert>
        <AlertTitle>Sign-in is not configured</AlertTitle>
        <AlertDescription>Set the NEXT_PUBLIC_OCTAP_* variables in .env.local (see .env.example).</AlertDescription>
      </Alert>
    );
  }
  if (status === "signed-out") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Sign in to see your points</CardTitle>
          <CardDescription>One Google account, no store password. Your OctaP membership is your account.</CardDescription>
        </CardHeader>
        <CardContent>
          <GoogleSignInButton />
        </CardContent>
      </Card>
    );
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load your account</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!me) {
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  }

  const b = me.balance;
  return (
    <div className="flex flex-col gap-6">
      <section className="grid gap-4 sm:grid-cols-3" aria-label="Balance">
        <Card>
          <CardHeader>
            <CardDescription>Available points</CardDescription>
            <CardTitle className="text-3xl tabular-nums">{formatPoints(b.confirmedBalance)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Pending</CardDescription>
            <CardTitle className="text-3xl tabular-nums">+{formatPoints(b.pendingEarn)}</CardTitle>
            {b.pendingRedemption > 0 && (
              <p className="text-xs text-muted-foreground">−{formatPoints(b.pendingRedemption)} being redeemed</p>
            )}
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Lifetime</CardDescription>
            <CardTitle className="text-3xl tabular-nums">{formatPoints(b.lifetimeEarned)}</CardTitle>
            <p className="text-xs text-muted-foreground">{formatPoints(b.lifetimeRedeemed)} redeemed</p>
          </CardHeader>
        </Card>
      </section>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>History</CardTitle>
            <CardDescription>Your latest 20 transactions</CardDescription>
          </div>
          <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : undefined} aria-hidden />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {me.transactions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No transactions yet. Your first order earns points.</p>
          ) : (
            <ul className="divide-y">
              {me.transactions.map((tx) => (
                <li key={tx.id} className="flex items-center gap-3 py-3 text-sm">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{TYPE_LABEL[tx.transactionType]}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {dateTime.format(new Date(tx.createdAt))}
                      {tx.receiptReference ? ` · ${tx.receiptReference}` : ""}
                    </span>
                  </div>
                  <Badge variant={statusVariant(tx.status)}>{tx.status}</Badge>
                  <span className="w-20 text-right font-medium tabular-nums">{signedPoints(tx)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <MyVouchers />

      <p className="text-xs text-muted-foreground">
        Member ID <code className="font-mono">{me.memberId}</code>
      </p>
    </div>
  );
}
