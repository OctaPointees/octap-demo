"use client";

import { OctapAuthError } from "@octap/browser-sdk";
import { ArrowLeft, CreditCard, Loader2, Package, Truck } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { useRefreshMember } from "@/components/auth/member-provider";
import { EarnEstimateCard } from "@/components/orders/earn-estimate-card";
import { EarnNotice } from "@/components/orders/earn-notice";
import { OrderTimeline } from "@/components/orders/order-timeline";
import { RedeemPanel } from "@/components/orders/redeem-panel";
import { RefundButton } from "@/components/orders/refund-button";
import { spendOrderVoucher } from "@/components/orders/spend-order-voucher";
import { VoucherPanel } from "@/components/orders/voucher-panel";
import { StatusPill, type PillTone } from "@/components/rewards/status-pill";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import { STATUS_LABEL } from "@/lib/orders/labels";
import type { OrderStatus, OrderView, PayResponse } from "@/lib/orders/types";
import { signingProblem } from "@/lib/octap/signing-errors";
import { formatPoints } from "@/lib/points";
import { queryKeys } from "@/lib/query-client";

const POLL_MS = 3000;
const SIGN_IN_AGAIN = new Set([
  "not-signed-in",
  "session-expired",
  "token-expired",
]);

const STATUS_TONE: Record<OrderStatus, PillTone> = {
  pending: "brand",
  awaiting_payment: "brand",
  paid: "positive",
  payment_failed: "negative",
  refunded: "neutral",
};

/** The page's cards: white, rounded, a hairline border. */
const PANEL = "overflow-hidden rounded-2xl border bg-card";

function needsPolling(order: OrderView): boolean {
  return (
    order.status === "awaiting_payment" ||
    order.earn.state === "pending" ||
    order.earn.state === "checking"
  );
}

function messageOf(error: unknown): string {
  const problem = error instanceof OctapAuthError ? signingProblem(error.code) : null;
  if (problem) return `${problem.title}. ${problem.body}`;
  return error instanceof Error ? error.message : String(error);
}

export function OrderPage({ orderId }: { orderId: string }) {
  const { status } = useAuth();

  if (status === "loading")
    return <Skeleton className="h-96 w-full max-w-xl" />;
  if (status !== "signed-in") {
    return (
      <div className="flex flex-col items-start gap-3">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Your order
        </h1>
        <p className="text-muted-foreground">
          Sign in with the button at the top of the page to see this order.
        </p>
      </div>
    );
  }
  return <SignedInOrder orderId={orderId} />;
}

function SignedInOrder({ orderId }: { orderId: string }) {
  const { auth, user, expireSession } = useAuth();
  const refreshMember = useRefreshMember();
  const queryClient = useQueryClient();
  const memberId = user?.memberId ?? "";
  // While payment or the earn is still settling, the order is read again every few seconds.
  const orderQuery = useQuery({
    queryKey: queryKeys.order(memberId, orderId),
    queryFn: () => api.get<OrderView>(`/api/orders/${orderId}`),
    refetchInterval: (query) =>
      query.state.data && needsPolling(query.state.data) ? POLL_MS : false,
  });
  const order = orderQuery.data ?? null;
  const loadError = orderQuery.error
    ? {
        status:
          orderQuery.error instanceof ApiError ? orderQuery.error.status : null,
        message: messageOf(orderQuery.error),
      }
    : null;
  // An action's answer is the order as it is now: it replaces the cached one.
  const setOrder = useCallback(
    (next: OrderView) =>
      queryClient.setQueryData(queryKeys.order(memberId, orderId), next),
    [queryClient, memberId, orderId],
  );
  const load = useCallback(
    () =>
      void queryClient.invalidateQueries({
        queryKey: queryKeys.order(memberId, orderId),
      }),
    [queryClient, memberId, orderId],
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  // Pay with a selected voucher first signs its use, then confirms it on-chain, then pays
  const [payStep, setPayStep] = useState<"signing" | "confirming" | "paying">(
    "paying",
  );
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

  // the header balance follows the earn: re-read it whenever the earn moves on
  const earnState = order?.earn.state;
  const lastEarnState = useRef(earnState);
  useEffect(() => {
    if (
      earnState &&
      lastEarnState.current &&
      earnState !== lastEarnState.current
    )
      void refreshMember();
    lastEarnState.current = earnState;
  }, [earnState, refreshMember]);

  async function pay() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPaying(true);
    setActionError(null);
    try {
      if (order?.vouchers.some((v) => v.state === "selected")) {
        if (!auth) throw new Error("Sign in again to use your vouchers.");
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
      if (error instanceof OctapAuthError && SIGN_IN_AGAIN.has(error.code))
        expireSession();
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
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Order not found
          </h1>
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

  const canPay =
    order.status === "pending" || order.status === "awaiting_payment";
  const settled = order.status === "paid" || order.status === "refunded";

  const shipTo = order.shipping && (
    <section
      className={`${PANEL} flex flex-col gap-2 p-6`}
      aria-labelledby="ship-to"
    >
      <h2
        id="ship-to"
        className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
      >
        <Truck className="size-4" aria-hidden /> Ship to
      </h2>
      <p className="font-semibold">
        {order.shipping.recipientName} · {order.shipping.phone}
      </p>
      <p className="text-sm text-muted-foreground">{order.shipping.address}</p>
    </section>
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/orders"
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Back to orders
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-heading text-4xl font-bold tracking-tight">
              Order{" "}
              <span className="font-mono text-3xl font-semibold text-muted-foreground">
                {order.id.slice(0, 8)}
              </span>
            </h1>
            <StatusPill tone={STATUS_TONE[order.status]}>
              {STATUS_LABEL[order.status]}
            </StatusPill>
          </div>
          <RefundButton
            orderId={order.id}
            status={order.status}
            onRefunded={load}
          />
        </div>
      </div>

      {actionError && (
        <Alert variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="flex flex-col gap-6">
          <section className={PANEL} aria-labelledby="summary">
            <header className="border-b px-6 py-5">
              <h2 id="summary" className="font-heading text-xl font-semibold">
                Summary
              </h2>
              <p className="text-sm text-muted-foreground">
                Prices as the store charged them.
              </p>
            </header>
            <ul className="divide-y">
              {order.items.map((item) => (
                <li
                  key={item.variantId ?? item.productId}
                  className="flex items-center gap-4 px-6 py-4"
                >
                  <span className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                    {item.imageUrl ? (
                      <Image
                        src={item.imageUrl}
                        alt=""
                        fill
                        sizes="44px"
                        className="object-cover"
                        unoptimized={item.imageUrl.endsWith(".svg")}
                      />
                    ) : (
                      <Package
                        className="size-5 text-muted-foreground"
                        aria-hidden
                      />
                    )}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold">
                      {item.slug ? (
                        <Link
                          href={`/products/${item.slug}`}
                          className="hover:underline"
                        >
                          {item.name}
                        </Link>
                      ) : (
                        item.name
                      )}{" "}
                      <span className="font-normal text-muted-foreground">
                        ×{item.qty}
                      </span>
                    </span>
                    {item.size && item.color && (
                      <span className="text-sm text-muted-foreground">
                        {item.size} · {item.color}
                      </span>
                    )}
                  </div>
                  <span className="font-semibold tabular-nums">
                    {formatVnd(item.unitMinor * item.qty)}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="flex flex-col gap-2 border-t bg-muted/40 px-6 py-5 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="tabular-nums">
                  {formatVnd(order.subtotalMinor)}
                </dd>
              </div>
              {order.vouchers.map((voucher) => (
                <div key={voucher.ownershipId} className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">
                    Voucher ({voucher.title})
                    {voucher.state === "selected" &&
                      order.status === "pending" &&
                      " · used when you pay"}
                    {/* after a refund: whether it came back as a new voucher */}
                    {voucher.returnState === "returned" && (
                      <span className="block text-xs text-emerald-700 dark:text-emerald-400">
                        Given back as a new voucher
                      </span>
                    )}
                    {voucher.returnState === "not_returned" && (
                      <span className="block text-xs">
                        Not given back
                        {voucher.returnNote ? `: ${voucher.returnNote}` : ""}
                      </span>
                    )}
                  </dt>
                  <dd className="text-emerald-700 tabular-nums dark:text-emerald-400">
                    −{formatVnd(voucher.discountMinor)}
                  </dd>
                </div>
              ))}
              {order.discountMinor > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">
                    Points ({formatPoints(order.pointsRedeemed)} pts)
                  </dt>
                  <dd className="text-emerald-700 tabular-nums dark:text-emerald-400">
                    −{formatVnd(order.discountMinor)}
                  </dd>
                </div>
              )}
              {order.shippingMinor > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">
                    Shipping (earns no points)
                  </dt>
                  <dd className="tabular-nums">
                    {formatVnd(order.shippingMinor)}
                  </dd>
                </div>
              )}
              <div className="mt-2 flex items-baseline justify-between gap-4 border-t pt-4">
                <dt className="text-base font-semibold">
                  {settled ? "Paid" : "To pay"}
                </dt>
                <dd className="text-2xl font-bold tabular-nums">
                  {formatVnd(order.chargeMinor)}
                </dd>
              </div>
            </dl>
          </section>

          {/* until the order is paid and earns for real, an estimate of its points */}
          {order.earn.state === "none" && <EarnEstimateCard order={order} />}

          {canPay && (
            <section className={`flex flex-col gap-4`} aria-label="Payment">
              {/* vouchers are chosen before points; chosen ones can be removed until Pay uses them */}
              {order.status === "pending" &&
                (order.vouchers.some((v) => v.state === "selected") ||
                  (order.discountMinor === 0 && order.vouchers.length === 0)) && (
                  <VoucherPanel
                    order={order}
                    onChange={setOrder}
                    onBusyChange={setUsingVoucher}
                    disabled={paying}
                  />
                )}
              {order.status === "pending" &&
                order.discountMinor === 0 &&
                !usingVoucher && (
                  <RedeemPanel
                    // vouchers change what points can cover: start the panel over
                    key={
                      order.vouchers.map((v) => v.ownershipId).join(",") ||
                      "no-voucher"
                    }
                    orderId={order.id}
                    onApplied={setOrder}
                    onBusyChange={setRedeeming}
                  />
                )}
              <Button
                size="lg"
                className="h-12 text-base"
                onClick={() => void pay()}
                disabled={paying || redeeming || usingVoucher}
              >
                {paying ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <CreditCard aria-hidden />
                )}
                {paying
                  ? payStep === "signing"
                    ? "Using your voucher…"
                    : payStep === "confirming"
                      ? "Verifying voucher…"
                      : "Paying…"
                  : order.status === "awaiting_payment"
                    ? "Resume payment"
                    : `Pay ${formatVnd(order.chargeMinor)}`}
              </Button>
              {order.paymentProvider !== "vnpay" && (
                <p className="text-center text-sm text-muted-foreground">
                  Demo payment: no money moves.
                </p>
              )}
            </section>
          )}
        </div>

        {/* on wide screens it stays in view, below the sticky site header, while the summary scrolls */}
        <div className="flex flex-col gap-6 lg:sticky lg:top-28">
          {shipTo}

          <section
            className={`${PANEL} flex flex-col gap-5 p-6`}
            aria-labelledby="progress"
          >
            <header>
              <h2 id="progress" className="font-heading text-xl font-semibold">
                Progress
              </h2>
              <p className="text-sm text-muted-foreground">
                Points are earned on the amount you paid, once the payment
                succeeds.
              </p>
            </header>
            <OrderTimeline order={order} />
            <EarnNotice
              earn={order.earn}
              retrying={retrying}
              onRetry={() => void retryEarn()}
            />
          </section>
        </div>
      </div>
    </div>
  );
}
