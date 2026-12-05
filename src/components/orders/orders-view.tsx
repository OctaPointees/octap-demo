"use client";

import { ChevronRight, Package } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/components/auth/auth-provider";
import { SignInButton } from "@/components/auth/sign-in-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { OrderListResponse } from "@/app/api/orders/route";
import { api } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import { STATUS_LABEL } from "@/lib/orders/labels";
import type { OrderSummary } from "@/lib/orders/types";
import { formatPoints } from "@/lib/points";
import { queryErrorText, queryKeys } from "@/lib/query-client";

const DATE = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" });

function pointsLine(order: OrderSummary): string | null {
  const parts: string[] = [];
  if (order.pointsEarned !== null && order.earnState !== "failed" && order.earnState !== "none") {
    const verb = order.earnState === "reversed" ? "taken back" : order.earnState === "confirmed" ? "earned" : "pending";
    parts.push(`+${formatPoints(order.pointsEarned)} pts ${verb}`);
  }
  if (order.pointsRedeemed > 0) parts.push(`${formatPoints(order.pointsRedeemed)} pts used`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** The signed-in customer's orders, newest first. The server lists only their own. */
export function OrdersView() {
  const { status, user } = useAuth();
  const memberId = user?.memberId ?? null;
  const ordersQuery = useQuery({
    queryKey: queryKeys.orders(memberId ?? ""),
    queryFn: () => api.get<OrderListResponse>("/api/orders").then((body) => body.orders),
    enabled: status === "signed-in" && memberId !== null,
  });
  const orders: OrderSummary[] | null = memberId ? (ordersQuery.data ?? null) : null;
  // a failed re-read keeps the list on screen; the error shows only when there is nothing to show
  const error = !orders && ordersQuery.error ? queryErrorText(ordersQuery.error) : null;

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
          <CardTitle>Sign in to see your orders</CardTitle>
          <CardDescription>Your orders are kept with your OctaP membership.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignInButton size="default" />
        </CardContent>
      </Card>
    );
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load your orders</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!orders) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
      </div>
    );
  }
  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-muted-foreground">No orders yet.</p>
        <Button asChild variant="outline">
          <Link href="/">Start shopping</Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="flex flex-col divide-y border-y">
      {orders.map((order) => {
        const points = pointsLine(order);
        return (
          <li key={order.id}>
            <Link href={`/orders/${order.id}`} className="flex items-center gap-4 py-4 hover:bg-muted/50">
              <div className="relative size-16 shrink-0 overflow-hidden bg-muted">
                {order.firstItemImageUrl ? (
                  <Image
                    src={order.firstItemImageUrl}
                    alt=""
                    fill
                    sizes="64px"
                    className="object-cover"
                    unoptimized={order.firstItemImageUrl.endsWith(".svg")}
                  />
                ) : (
                  <Package className="m-auto size-6 text-muted-foreground" aria-hidden />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm">{order.id.slice(0, 8)}</span>
                  <Badge variant={order.status === "paid" ? "default" : "secondary"}>{STATUS_LABEL[order.status]}</Badge>
                </div>
                <span className="truncate text-sm">
                  {order.firstItemName ?? "Order"}
                  {order.itemCount > 1 && <span className="text-muted-foreground"> and {order.itemCount - 1} more</span>}
                </span>
                <span className="text-xs text-muted-foreground">
                  {DATE.format(new Date(order.createdAt))}
                  {points && ` · ${points}`}
                </span>
              </div>
              <span className="text-right font-semibold tabular-nums">{formatVnd(order.chargeMinor)}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
