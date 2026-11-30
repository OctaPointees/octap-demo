"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { CartLines } from "@/components/cart/cart-lines";
import { clearCart, useCart } from "@/components/cart/cart-store";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import type { CreateOrderBody, OrderView } from "@/lib/orders/types";

/**
 * Reviews the cart and places a pending order. Payment happens on the order page,
 * where the server's own totals are shown.
 */
export function CheckoutView() {
  const { lines, count, subtotalMinor } = useCart();
  const { status, expireSession } = useAuth();
  const router = useRouter();
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function placeOrder() {
    if (placing) return;
    setPlacing(true);
    setError(null);
    try {
      const body: CreateOrderBody = { items: lines.map((line) => ({ productId: line.productId, qty: line.qty })) };
      const order = await api.post<OrderView>("/api/orders", body);
      clearCart();
      router.push(`/orders/${order.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expireSession();
      setError(e instanceof Error ? e.message : String(e));
      setPlacing(false);
    }
  }

  if (count === 0) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Checkout</h1>
        <p className="text-muted-foreground">Your cart is empty.</p>
        <Button asChild variant="outline">
          <Link href="/">Back to the shop</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Checkout</h1>

      <Card>
        <CardHeader>
          <CardTitle>Your order</CardTitle>
          <CardDescription>The store confirms the prices when you place the order.</CardDescription>
        </CardHeader>
        <CardContent>
          <CartLines lines={lines} />
        </CardContent>
        <CardFooter className="flex-col items-stretch gap-4">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="text-lg font-semibold tabular-nums">{formatVnd(subtotalMinor)}</span>
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertTitle>Could not place the order</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {status === "signed-in" ? (
            <Button size="lg" onClick={() => void placeOrder()} disabled={placing}>
              {placing ? <Loader2 className="animate-spin" aria-hidden /> : <ArrowRight aria-hidden />}
              {placing ? "Placing order…" : "Place order"}
            </Button>
          ) : status === "unconfigured" ? (
            <p className="text-sm text-muted-foreground">Sign-in is not configured, so orders can&apos;t be placed.</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sign in with the button at the top of the page to place your order and earn points.
            </p>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
