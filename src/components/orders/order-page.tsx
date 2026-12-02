"use client";

import { OctapAuthError } from "@octap/browser-sdk";
import { CreditCard, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { useMember } from "@/components/auth/member-provider";
import { EarnNotice } from "@/components/orders/earn-notice";
import { OrderTimeline } from "@/components/orders/order-timeline";
import { RedeemPanel } from "@/components/orders/redeem-panel";
import { RefundButton } from "@/components/orders/refund-button";
import { spendOrderVoucher } from "@/components/orders/spend-order-voucher";
import { VoucherPanel } from "@/components/orders/voucher-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import { STATUS_LABEL } from "@/lib/orders/labels";
import type { OrderView, PayResponse } from "@/lib/orders/types";
import { formatPoints } from "@/lib/points";

const POLL_MS = 3000;
const SIGN_IN_AGAIN = new Set(["not-signed-in", "session-expired", "token-expired"]);


function needsPolling(order: OrderView): boolean {
  return order.status === "awaiting_payment" || order.earn.state === "pending" || order.earn.state === "checking";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function OrderPage({ orderId }: { orderId: string }) {
  const { status } = useAuth();

  if (status === "loading") return <Skeleton className="h-96 w-full max-w-xl" />;
  if (status !== "signed-in") {
    return (
      <div className="flex flex-col items-start gap-3">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Your order</h1>
        <p className="text-muted-foreground">Sign in with the button at the top of the page to see this order.</p>
      </div>
    );
  }
  return <SignedInOrder orderId={orderId} />;
}

function SignedInOrder({ orderId }: { orderId: string }) {
  const { auth, expireSession } = useAuth();
  const { refresh: refreshMember } = useMember();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [loadError, setLoadError] = useState<{ status: number | null; message: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  // Pay with a selected voucher first signs its use, then confirms it on-chain, then pays
  const [payStep, setPayStep] = useState<"signing" | "confirming" | "paying">("paying");
  // a points redemption under way holds back payment, so the total can't change after paying
  const [redeeming, setRedeeming] = useState(false);
  const [usingVoucher, setUsingVoucher] = useState(false);
  const [retrying, setRetrying] = useState(false);
  // a click is ignored while another request for the same action is in flight
  const inFlight = useRef(false);

  const handleError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) expireSession();
    },
    [expireSession],
  );

  const fetchOrder = useCallback(
    (isActive: () => boolean = () => true) =>
      api.get<OrderView>(`/api/orders/${orderId}`).then(
        (next) => {
          if (!isActive()) return;
          setOrder(next);
          setLoadError(null);
        },
        (error: unknown) => {
          if (!isActive()) return;
          handleError(error);
          setLoadError({ status: error instanceof ApiError ? error.status : null, message: messageOf(error) });
        },
      ),
    [orderId, handleError],
  );
  const load = useCallback(() => void fetchOrder(), [fetchOrder]);

  useEffect(() => {
    let active = true;
    void fetchOrder(() => active);
    return () => {
      active = false;
    };
  }, [fetchOrder]);

  const polling = order ? needsPolling(order) : false;
  useEffect(() => {
    if (!polling) return;
    const timer = window.setInterval(load, POLL_MS);
    return () => window.clearInterval(timer);
  }, [polling, load]);

  // the header balance follows the earn: re-read it whenever the earn moves on
  const earnState = order?.earn.state;
  const lastEarnState = useRef(earnState);
  useEffect(() => {
    if (earnState && lastEarnState.current && earnState !== lastEarnState.current) void refreshMember();
    lastEarnState.current = earnState;
  }, [earnState, refreshMember]);

  async function pay() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPaying(true);
    setActionError(null);
    try {
      if (order?.voucher?.state === "selected") {
        if (!auth) throw new Error("Sign in again to use the voucher.");
        setOrder(await spendOrderVoucher(auth, orderId, setPayStep));
      }
      setPayStep("paying");
      const result = await api.post<PayResponse>(`/api/orders/${orderId}/pay`);
      if (result.redirectUrl) {
        window.location.assign(result.redirectUrl);
        return;
      }
      setOrder(result.order);
      void refreshMember();
    } catch (error) {
      if (error instanceof OctapAuthError && SIGN_IN_AGAIN.has(error.code)) expireSession();
      handleError(error);
      setActionError(messageOf(error));
      load();
    } finally {
      inFlight.current = false;
      setPaying(false);
      setPayStep("paying");
    }
  }

  async function retryEarn() {
    if (inFlight.current) return;
    inFlight.current = true;
    setRetrying(true);
    setActionError(null);
    try {
      setOrder(await api.post<OrderView>(`/api/orders/${orderId}/earn`));
    } catch (error) {
      handleError(error);
      setActionError(messageOf(error));
    } finally {
      inFlight.current = false;
      setRetrying(false);
    }
  }

  if (!order) {
    if (loadError?.status === 404) {
      return (
        <div className="flex flex-col items-start gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Order not found</h1>
          <Button asChild variant="outline">
            <Link href="/">Back to the shop</Link>
          </Button>
        </div>
      );
    }
    if (loadError) {
      return (
        <Alert variant="destructive" className="max-w-xl">
          <AlertTitle>Could not load the order</AlertTitle>
          <AlertDescription>{loadError.message}</AlertDescription>
        </Alert>
      );
    }
    return <Skeleton className="h-96 w-full max-w-xl" />;
  }

  const canPay = order.status === "pending" || order.status === "awaiting_payment";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Order <span className="font-mono text-lg text-muted-foreground">{order.id.slice(0, 8)}</span>
        </h1>
        <Badge variant={order.status === "paid" ? "default" : "secondary"}>{STATUS_LABEL[order.status]}</Badge>
      </div>

      {actionError && (
        <Alert variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
          <CardDescription>Prices as the store charged them.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ul className="flex flex-col gap-2 text-sm">
            {order.items.map((item) => (
              <li key={item.variantId ?? item.productId} className="flex justify-between gap-4">
                <span className="flex flex-col">
                  <span>
                    {item.slug ? (
                      <Link href={`/products/${item.slug}`} className="hover:underline">
                        {item.name}
                      </Link>
                    ) : (
                      item.name
                    )}{" "}
                    <span className="text-muted-foreground">×{item.qty}</span>
                  </span>
                  {item.size && item.color && (
                    <span className="text-xs text-muted-foreground">
                      {item.size} · {item.color}
                    </span>
                  )}
                </span>
                <span className="tabular-nums">{formatVnd(item.unitMinor * item.qty)}</span>
              </li>
            ))}
          </ul>
          <dl className="flex flex-col gap-1 border-t pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="tabular-nums">{formatVnd(order.subtotalMinor)}</dd>
            </div>
            {order.voucher && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  Voucher ({order.voucher.title}){order.voucher.state === "selected" && order.status === "pending" && " · used when you pay"}
                </dt>
                <dd className="tabular-nums">−{formatVnd(order.voucher.discountMinor)}</dd>
              </div>
            )}
            {order.discountMinor > 0 && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Points discount ({formatPoints(order.pointsRedeemed)} pts)</dt>
                <dd className="tabular-nums">−{formatVnd(order.discountMinor)}</dd>
              </div>
            )}
            {order.shippingMinor > 0 && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Shipping (earns no points)</dt>
                <dd className="tabular-nums">{formatVnd(order.shippingMinor)}</dd>
              </div>
            )}
            <div className="flex justify-between text-base font-semibold">
              <dt>{order.status === "paid" || order.status === "refunded" ? "Paid" : "To pay"}</dt>
              <dd className="tabular-nums">{formatVnd(order.chargeMinor)}</dd>
            </div>
          </dl>
          {order.shipping && (
            <div className="flex flex-col gap-0.5 border-t pt-3 text-sm">
              <span className="font-medium">Ship to</span>
              <span>
                {order.shipping.recipientName} · {order.shipping.phone}
              </span>
              <span className="text-muted-foreground">{order.shipping.address}</span>
            </div>
          )}
        </CardContent>
        {canPay && (
          <CardFooter className="flex-col items-stretch gap-3">
            {/* a voucher is chosen before points; a chosen one can be removed until Pay uses it */}
            {order.status === "pending" &&
              (order.voucher?.state === "selected" || (order.discountMinor === 0 && !order.voucher)) && (
              <VoucherPanel order={order} onChange={setOrder} onBusyChange={setUsingVoucher} disabled={paying} />
            )}
            {order.status === "pending" && order.discountMinor === 0 && !usingVoucher && (
              <RedeemPanel
                // a voucher changes what points can cover: start the panel over
                key={order.voucher?.ownershipId ?? "no-voucher"}
                orderId={order.id}
                onApplied={setOrder}
                onBusyChange={setRedeeming}
              />
            )}
            <Button size="lg" onClick={() => void pay()} disabled={paying || redeeming || usingVoucher}>
              {paying ? <Loader2 className="animate-spin" aria-hidden /> : <CreditCard aria-hidden />}
              {paying
                ? payStep === "signing"
                  ? "Using your voucher…"
                  : payStep === "confirming"
                    ? "Confirming voucher on-chain…"
                    : "Paying…"
                : order.status === "awaiting_payment"
                  ? "Resume payment"
                  : `Pay ${formatVnd(order.chargeMinor)}`}
            </Button>
            {order.paymentProvider !== "vnpay" && (
              <p className="text-center text-xs text-muted-foreground">Demo payment: no money moves.</p>
            )}
          </CardFooter>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Progress</CardTitle>
          <CardDescription>Points are earned on the amount you paid, once the payment succeeds.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <OrderTimeline order={order} />
          <EarnNotice earn={order.earn} retrying={retrying} onRetry={() => void retryEarn()} />
        </CardContent>
      </Card>

      <RefundButton orderId={order.id} status={order.status} onRefunded={load} />
    </div>
  );
}
