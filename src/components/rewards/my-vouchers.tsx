"use client";

import { Check, Copy, ExternalLink, RefreshCw, Ticket } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { useMyVouchers } from "@/components/rewards/rewards-client";
import { StatusPill, type PillTone } from "@/components/rewards/status-pill";
import { VoucherTicket } from "@/components/rewards/voucher-ticket";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { voucherReceiptUrl } from "@/lib/receipts";
import { type MemberVoucher, type OwnershipStatus } from "@/lib/rewards/types";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

const STATUS: Record<OwnershipStatus, { label: string; tone: PillTone }> = {
  AVAILABLE: { label: "Ready to use", tone: "positive" },
  RESERVED: { label: "Verifying…", tone: "neutral" },
  REDEEMED: { label: "Used", tone: "neutral" },
  EXPIRED: { label: "Expired", tone: "negative" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

function detail(v: MemberVoucher): string {
  if (v.status === "REDEEMED" && v.redeemedAt) return `Used ${date.format(new Date(v.redeemedAt))}`;
  if (v.status === "RESERVED") return "Your claim is being verified";
  if (v.status === "CANCELLED") return "Cancelled, points returned";
  if (v.expiresAt) return `${v.status === "EXPIRED" ? "Expired" : "Use by"} ${date.format(new Date(v.expiresAt))}`;
  return `Claimed ${date.format(new Date(v.claimedAt))}`;
}

/** Copies a voucher's code, and says so for a moment. */
function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))}
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      aria-label={`Copy code ${code}`}
    >
      {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/** The signed-in member's vouchers, with a Use button on each one that is ready. */
export function MyVouchers() {
  const { status, receiptUrl } = useAuth();
  const { vouchers, error, loading, reload } = useMyVouchers();

  if (status !== "signed-in") return null;

  return (
    <section className="flex flex-col" aria-labelledby="my-vouchers-title">
      <header className="flex items-center justify-between gap-4 pb-3">
        <div>
          <h2 id="my-vouchers-title" className="font-heading text-lg font-semibold">
            My vouchers
          </h2>
          <p className="text-xs text-muted-foreground">Vouchers you bought with points</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void reload()} disabled={loading}>
          <RefreshCw className={loading ? "animate-spin" : undefined} aria-hidden />
          Refresh
        </Button>
      </header>

      {error && <p className="pb-3 text-sm text-destructive">{error}</p>}
      {!vouchers ? (
        <div className="flex flex-col gap-2 border-t pt-4">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : vouchers.length === 0 ? (
        <p className="border-t py-6 text-sm text-muted-foreground">
          No vouchers yet.{" "}
          <Link href="/rewards" className="underline underline-offset-4">
            Browse vouchers
          </Link>
        </p>
      ) : (
        <ul className="flex flex-col gap-3 border-t pt-4">
          {vouchers.map((v) => (
            <VoucherTicket
              key={v.ownershipId}
              stub={
                <>
                  <StatusPill tone={STATUS[v.status].tone}>{STATUS[v.status].label}</StatusPill>
                  {v.status === "AVAILABLE" && (
                    // used on an order at checkout, where its discount is applied
                    <Button size="sm" variant="outline" asChild>
                      <Link href="/">Use at checkout</Link>
                    </Button>
                  )}
                </>
              }
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                <Ticket className="size-4" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="text-sm">
                  <span className="font-semibold">{v.title}</span>{" "}
                  <span className="text-xs text-muted-foreground">{detail(v)}</span>
                </p>
                <div className="flex items-center gap-3">
                  <code className="truncate rounded-md border bg-muted px-2 py-0.5 font-mono text-xs font-medium">
                    {v.serialCode}
                  </code>
                  <CopyCode code={v.serialCode} />
                  {receiptUrl && (
                    // OctaP's public receipt of this copy: what happened to it, and the check anyone can run
                    <a
                      href={voucherReceiptUrl(receiptUrl, v.serialCode)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                    >
                      <ExternalLink className="size-3.5" aria-hidden />
                      View receipt
                    </a>
                  )}
                </div>
              </div>
            </VoucherTicket>
          ))}
        </ul>
      )}
    </section>
  );
}
