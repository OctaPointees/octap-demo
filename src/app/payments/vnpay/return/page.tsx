import { CheckCircle2, CircleAlert, CircleX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { getVnpayEnv } from "@/lib/env";
import { formatVnd } from "@/lib/money";
import { readResult, verifySignature, vnpParams } from "@/lib/payments/vnpay-sign";

export const metadata: Metadata = { title: "Payment result | Thread & Co." };
export const dynamic = "force-dynamic";

type View = { tone: "ok" | "failed" | "unknown"; title: string; body: string };

/**
 * Where VNPay sends the customer back. It only shows the result: the order is paid and
 * earns on VNPay's IPN, never here, since anyone can open this URL.
 */
export default async function VnpayReturnPage({ searchParams }: PageProps<"/payments/vnpay/return">) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") query.set(key, value);
  }

  const env = getVnpayEnv();
  const params = vnpParams(query);
  const valid = env !== null && verifySignature(params, env.hashSecret);
  const result = readResult(params);

  let view: View;
  if (!valid) {
    view = {
      tone: "unknown",
      title: "We couldn't check this payment result",
      body: "Your order page shows what the store actually received from VNPay.",
    };
  } else if (result.success) {
    view = {
      tone: "ok",
      title: "Payment received",
      body: "Your order is confirmed once VNPay notifies the store, and your points are earned then. This usually takes a few seconds.",
    };
  } else if (result.responseCode === "24") {
    view = { tone: "failed", title: "Payment cancelled", body: "You cancelled at VNPay, so nothing was charged and no points were earned." };
  } else {
    view = {
      tone: "failed",
      title: "Payment didn't go through",
      body: `VNPay answered code ${result.responseCode ?? "unknown"}. Nothing was charged and no points were earned.`,
    };
  }

  const Icon = view.tone === "ok" ? CheckCircle2 : view.tone === "failed" ? CircleX : CircleAlert;
  const iconClass =
    view.tone === "ok"
      ? "text-emerald-600 dark:text-emerald-400"
      : view.tone === "failed"
        ? "text-destructive"
        : "text-muted-foreground";

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6 py-8">
      <Card>
        <CardHeader>
          <Icon className={`size-8 ${iconClass}`} aria-hidden />
          <CardTitle className="mt-2 text-xl">{view.title}</CardTitle>
          <CardDescription>{view.body}</CardDescription>
        </CardHeader>
        {valid && result.amountMinor !== null && (
          <CardContent className="text-sm text-muted-foreground">
            Amount <span className="font-medium text-foreground tabular-nums">{formatVnd(result.amountMinor)}</span>
            {result.transactionNo && result.transactionNo !== "0" && (
              <>
                {" "}
                · VNPay ref <code className="font-mono">{result.transactionNo}</code>
              </>
            )}
          </CardContent>
        )}
        <CardFooter>
          {result.orderId ? (
            <Button asChild>
              <Link href={`/orders/${result.orderId}`}>View your order</Link>
            </Button>
          ) : (
            <Button asChild variant="outline">
              <Link href="/">Back to the shop</Link>
            </Button>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
