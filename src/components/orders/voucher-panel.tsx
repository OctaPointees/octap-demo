"use client";

import { Loader2, TicketPercent, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { errorText } from "@/components/rewards/rewards-client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import type { OrderView } from "@/lib/orders/types";
import type { OrderVoucherQuote } from "@/lib/orders/voucher-types";

interface VoucherPanelProps {
  order: OrderView;
  onChange: (order: OrderView) => void;
  onBusyChange: (busy: boolean) => void;
  /** While paying: the chosen voucher is being used and can't be changed. */
  disabled: boolean;
}

/**
 * Chooses one of the customer's vouchers for this order. Choosing discounts the order at once but
 * signs nothing: the voucher is used on-chain only when the customer presses Pay, so a voucher is
 * never spent on an order nobody pays. Until then it can be removed.
 */
export function VoucherPanel({ order, onChange, onBusyChange, disabled }: VoucherPanelProps) {
  const { expireSession } = useAuth();
  const [quote, setQuote] = useState<OrderVoucherQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = order.voucher?.state === "selected" ? order.voucher : null;

  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  // unmounted when points are applied or the order is paid: report it idle then
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const load = useCallback(() => {
    api.get<OrderVoucherQuote>(`/api/orders/${order.id}/voucher`).then(setQuote, (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) expireSession();
      setQuote({ state: "closed", options: [] });
    });
  }, [order.id, expireSession]);
  // the list only matters while nothing is chosen; after removing, it is read again
  useEffect(() => {
    if (!selected) load();
  }, [selected, load]);

  async function run(request: () => Promise<OrderView>) {
    if (busy || disabled) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await request());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expireSession();
      setError(errorText(e));
      load();
    } finally {
      setBusy(false);
    }
  }

  const choose = (serialCode: string) =>
    run(() => api.post<OrderView>(`/api/orders/${order.id}/voucher`, { serialCode }));
  const remove = () => run(() => api<OrderView>(`/api/orders/${order.id}/voucher`, { method: "DELETE" }));

  if (selected) {
    return (
      <section aria-labelledby="use-voucher" className="flex flex-col gap-2 rounded-lg border p-4">
        <h3 id="use-voucher" className="flex items-center gap-2 font-semibold">
          <TicketPercent className="size-4" aria-hidden /> Voucher
        </h3>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="flex flex-col">
            <span className="font-medium">{selected.title}</span>
            <span className="text-xs text-muted-foreground">Used when you pay. Until then you can remove it.</span>
          </span>
          <span className="font-semibold tabular-nums">−{formatVnd(selected.discountMinor)}</span>
          <Button variant="ghost" size="sm" onClick={() => void remove()} disabled={busy || disabled}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
            Remove
          </Button>
        </div>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </section>
    );
  }

  if (!quote || quote.state !== "open") return null;

  return (
    <section aria-labelledby="use-voucher" className="flex flex-col gap-3 rounded-lg border p-4">
      <h3 id="use-voucher" className="flex items-center gap-2 font-semibold">
        <TicketPercent className="size-4" aria-hidden /> Use a voucher
      </h3>
      {quote.options.length === 0 ? (
        <p className="text-sm text-muted-foreground">You have no vouchers ready to use. Get one in Rewards.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Your vouchers">
          {quote.options.map((option) => {
            const usable = option.discountMinor !== null;
            return (
              <li key={option.ownershipId}>
                <button
                  type="button"
                  disabled={!usable || busy || disabled}
                  onClick={() => void choose(option.serialCode)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 border border-foreground/20 px-3 py-2 text-left text-sm",
                    usable ? "hover:border-foreground" : "cursor-not-allowed opacity-60",
                  )}
                >
                  <span className="flex flex-col">
                    <span className="font-medium">{option.title}</span>
                    <span className="text-xs text-muted-foreground">{option.reason ?? option.serialCode}</span>
                  </span>
                  {usable && (
                    <span className="flex items-center gap-2 font-semibold tabular-nums">
                      −{formatVnd(option.discountMinor!)}
                      <span className="text-xs font-normal underline">Apply</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {busy && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Applying…
        </p>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <p className="text-xs text-muted-foreground">
        A voucher comes before points and doesn&apos;t cover shipping. It is used only when you pay.
      </p>
    </section>
  );
}
