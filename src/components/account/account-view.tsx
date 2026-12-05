"use client";

import type { LoyaltyTransactionDto } from "@octap/sdk";
import { ArrowDown, ArrowRight, ArrowUp, RefreshCw, Tag } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { SignInButton } from "@/components/auth/sign-in-button";
import { useMember } from "@/components/auth/member-provider";
import { LevelCard } from "@/components/account/level-card";
import { MyVouchers } from "@/components/rewards/my-vouchers";
import { StatusPill, type PillTone } from "@/components/rewards/status-pill";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "cn";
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

function isOutgoing(tx: LoyaltyTransactionDto): boolean {
  return tx.transactionType === "REDEEM" || tx.transactionType === "EXPIRY";
}

function signedPoints(tx: LoyaltyTransactionDto): string {
  const amount = tx.pointsAmount ?? tx.estimatedPoints;
  if (amount === null || amount === undefined) return "—";
  return `${isOutgoing(tx) ? "−" : "+"}${formatPoints(Math.abs(amount))}`;
}

function statusTone(status: LoyaltyTransactionDto["status"]): PillTone {
  return status === "FAILED" ? "negative" : "neutral";
}

/** The page title, its one-line summary and the link to the orders. */
function Intro({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div className="flex flex-col gap-1.5">
        <h1 className="font-heading text-4xl font-bold tracking-tight">Your rewards</h1>
        <p className="text-sm text-muted-foreground">
          {signedIn
            ? "Track your OctaP points balance, recent activity, and active checkout vouchers."
            : "Earn points on every order and redeem them for checkout vouchers."}
        </p>
      </div>
      <Link
        href="/orders"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-4 hover:no-underline"
      >
        Your orders <ArrowRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}

function StatCard({
  label,
  badge,
  value,
  note,
}: {
  label: string;
  badge?: ReactNode;
  value: string;
  note?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-5">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        {badge}
      </div>
      <div className="flex flex-col gap-1">
        <span className="font-heading text-4xl font-bold tracking-tight tabular-nums">{value}</span>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
    </div>
  );
}

export function AccountView() {
  const { status } = useAuth();
  const { me, loading, error, refresh } = useMember();
  const signedIn = status === "signed-in";

  let body: ReactNode;
  if (status === "unconfigured") {
    body = (
      <Alert>
        <AlertTitle>Sign-in is not configured</AlertTitle>
        <AlertDescription>Set the NEXT_PUBLIC_OCTAP_* variables in .env.local (see .env.example).</AlertDescription>
      </Alert>
    );
  } else if (status === "signed-out") {
    body = (
      <section className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Tag className="size-5" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="font-heading text-lg font-semibold">Sign in to see your points</h2>
          <p className="text-sm text-muted-foreground">
            One Google account, no store password. Your OctaP membership is your account.
          </p>
        </div>
        <SignInButton size="default" />
      </section>
    );
  } else if (error) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Could not load your account</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  } else if (!me) {
    body = (
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
    );
  } else {
    const b = me.balance;
    body = (
      <>
        <section className="grid gap-4 sm:grid-cols-3" aria-label="Balance">
          <StatCard
            label="Available points"
            badge={b.confirmedBalance > 0 && <StatusPill tone="brand">Redeemable</StatusPill>}
            value={formatPoints(b.confirmedBalance)}
          />
          <StatCard
            label="Pending"
            value={`+${formatPoints(b.pendingEarn)}`}
            note={
              b.pendingRedemption > 0
                ? `−${formatPoints(b.pendingRedemption)} being redeemed`
                : "Added once the order's points are confirmed"
            }
          />
          <StatCard
            label="Lifetime"
            value={formatPoints(b.lifetimeEarned)}
            note={`${formatPoints(b.lifetimeRedeemed)} redeemed`}
          />
        </section>

        {me.levelCard && <LevelCard card={me.levelCard} />}

        <MyVouchers />

        <section className="overflow-hidden rounded-xl border bg-card" aria-labelledby="history-title">
          <header className="flex items-center justify-between gap-4 border-b px-5 py-4">
            <div>
              <h2 id="history-title" className="font-heading text-lg font-semibold">
                History
              </h2>
              <p className="text-xs text-muted-foreground">Your latest 20 transactions</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw className={loading ? "animate-spin" : undefined} aria-hidden />
              Refresh
            </Button>
          </header>
          {me.transactions.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted-foreground">No transactions yet. Your first order earns points.</p>
          ) : (
            <ul className="divide-y">
              {me.transactions.map((tx) => {
                const outgoing = isOutgoing(tx);
                return (
                  <li key={tx.id} className="flex items-center gap-4 px-5 py-4">
                    <span
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-full",
                        outgoing
                          ? "bg-muted text-muted-foreground"
                          : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
                      )}
                    >
                      {outgoing ? (
                        <ArrowUp className="size-4" aria-hidden />
                      ) : (
                        <ArrowDown className="size-4" aria-hidden />
                      )}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm font-semibold">{TYPE_LABEL[tx.transactionType]}</span>
                      <span className="truncate font-mono text-xs text-muted-foreground">
                        {dateTime.format(new Date(tx.createdAt))}
                        {tx.receiptReference ? ` · ${tx.receiptReference}` : ""}
                      </span>
                    </div>
                    <StatusPill tone={statusTone(tx.status)} dot={false} className="tracking-wide">
                      {tx.status}
                    </StatusPill>
                    <span
                      className={cn(
                        "w-24 text-right text-base font-semibold tabular-nums",
                        !outgoing && "text-emerald-700 dark:text-emerald-300",
                      )}
                    >
                      {signedPoints(tx)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <p className="text-xs text-muted-foreground">
          Member ID <code className="font-mono">{me.memberId}</code>
        </p>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Intro signedIn={signedIn} />
      {body}
    </div>
  );
}
