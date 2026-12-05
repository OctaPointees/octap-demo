"use client";

import { useQueryClient } from "@tanstack/react-query";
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
import { queryKeys } from "@/lib/query-client";
import type { CreateOrderBody, OrderView, ShippingDetails } from "@/lib/orders/types";
import { checkShipping, SHIPPING_FEE_MINOR, type ShippingField } from "@/lib/shipping";

const FIELDS: { field: ShippingField; label: string; autoComplete: string; type?: string; placeholder: string }[] = [
  { field: "recipientName", label: "Recipient", autoComplete: "name", placeholder: "Nguyễn Văn A" },
  { field: "phone", label: "Phone", autoComplete: "tel", type: "tel", placeholder: "0912 345 678" },
  {
    field: "address",
    label: "Address",
    autoComplete: "street-address",
    placeholder: "12 Lý Thường Kiệt, phường Trần Hưng Đạo, quận Hoàn Kiếm, Hà Nội",
  },
];

/**
 * Reviews the cart, takes the recipient's details and places a pending order. Payment happens on
 * the order page, where the server's own totals (shipping included) are shown.
 */
export function CheckoutView() {
  const { lines, count, subtotalMinor } = useCart();
  const { status, user, expireSession } = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shipping, setShipping] = useState<ShippingDetails>({ recipientName: "", phone: "", address: "" });
  const [fieldError, setFieldError] = useState<{ field: ShippingField; message: string } | null>(null);

  async function placeOrder() {
    if (placing) return;
    // the server checks again; this only shows a mistake before the round trip
    const checked = checkShipping(shipping);
    if (!checked.ok) {
      setFieldError({ field: checked.field, message: checked.message });
      document.getElementById(`shipping-${checked.field}`)?.focus();
      return;
    }
    setFieldError(null);
    setPlacing(true);
    setError(null);
    try {
      const body: CreateOrderBody = {
        items: lines.map((line) => ({ variantId: line.variantId, qty: line.qty })),
        shipping: checked.details,
      };
      const order = await api.post<OrderView>("/api/orders", body);
      // the cached order list doesn't have it yet: without this, Orders shows the old list for a while
      if (user) void queryClient.invalidateQueries({ queryKey: queryKeys.orders(user.memberId), exact: true });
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
          <CardTitle>Shipping</CardTitle>
          <CardDescription>Where the order goes. It is saved on the order.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {FIELDS.map(({ field, label, autoComplete, type, placeholder }) => {
            const invalid = fieldError?.field === field;
            return (
              <label key={field} className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium">{label}</span>
                {field === "address" ? (
                  <textarea
                    id={`shipping-${field}`}
                    rows={2}
                    value={shipping[field]}
                    autoComplete={autoComplete}
                    placeholder={placeholder}
                    aria-invalid={invalid}
                    aria-describedby={invalid ? "shipping-error" : undefined}
                    onChange={(event) => setShipping((current) => ({ ...current, [field]: event.target.value }))}
                    className="rounded-md border bg-transparent px-3 py-2 aria-invalid:border-destructive"
                  />
                ) : (
                  <input
                    id={`shipping-${field}`}
                    type={type ?? "text"}
                    value={shipping[field]}
                    autoComplete={autoComplete}
                    placeholder={placeholder}
                    inputMode={field === "phone" ? "tel" : undefined}
                    aria-invalid={invalid}
                    aria-describedby={invalid ? "shipping-error" : undefined}
                    onChange={(event) => setShipping((current) => ({ ...current, [field]: event.target.value }))}
                    className="h-10 rounded-md border bg-transparent px-3 aria-invalid:border-destructive"
                  />
                )}
                {invalid && (
                  <span id="shipping-error" className="text-xs text-destructive" role="alert">
                    {fieldError.message}
                  </span>
                )}
              </label>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your order</CardTitle>
          <CardDescription>The store confirms the prices when you place the order.</CardDescription>
        </CardHeader>
        <CardContent>
          <CartLines lines={lines} />
        </CardContent>
        <CardFooter className="flex-col items-stretch gap-4">
          <dl className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="tabular-nums">{formatVnd(subtotalMinor)}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Shipping (flat, earns no points)</dt>
              <dd className="tabular-nums">{formatVnd(SHIPPING_FEE_MINOR)}</dd>
            </div>
            <div className="flex items-center justify-between text-base font-semibold">
              <dt>Total</dt>
              <dd className="text-lg tabular-nums">{formatVnd(subtotalMinor + SHIPPING_FEE_MINOR)}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">You can use points to pay for the goods on the next page.</p>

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
