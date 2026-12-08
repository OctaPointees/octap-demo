"use client";

import { Loader2, TicketPercent, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { errorText } from "@/components/rewards/rewards-client";
import { VoucherTicket } from "@/components/rewards/voucher-ticket";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import type { OrderView } from "@/lib/orders/types";
import type { OrderVoucherQuote } from "@/lib/orders/voucher-types";

interface VoucherPanelProps {
  order: OrderView;
  onChange: (order: OrderView) => void;
  onBusyChange: (busy: boolean) => void;
  /** While paying: the chosen vouchers are being used and can't be changed. */
  disabled: boolean;
}

/**
 * Chooses the customer's vouchers for this order: up to 3, one of each kind. The Apply vouchers
 * button opens them in a side sheet, drawn as tickets; the sheet stays open to add more until the
 * order is full. Choosing discounts the order at once but signs nothing: all of them are used
 * on-chain together, with one signature, only when the customer presses Pay, so a voucher is
 * never spent on an order nobody pays. Until then each can be removed, from the order itself.
 */
export function VoucherPanel({ order, onChange, onBusyChange, disabled }: VoucherPanelProps) {
  const { expireSession } = useAuth();
  const [quote, setQuote] = useState<OrderVoucherQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  /** The voucher being applied or removed, to show the spinner on its own button. */
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = order.vouchers.filter((v) => v.state === "selected");
  /** Changes whenever a voucher is added or removed, so the list is read again. */
  const selectedKey = selected.map((v) => v.ownershipId).join(",");

  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  // unmounted when points are applied or the order is paid: report it idle then
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const load = useCallback(() => {
    api.get<OrderVoucherQuote>(`/api/orders/${order.id}/voucher`).then(setQuote, (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) expireSession();
      setQuote({ state: "closed", count: 0, max: 0, options: [] });
    });
  }, [order.id, expireSession]);
  // read again after each change: what a voucher adds depends on the others
  useEffect(() => {
    load();
  }, [selectedKey, load]);

  /** Runs a change to the order's voucher; resolves to true when it went through. */
  async function run(request: () => Promise<OrderView>): Promise<boolean> {
    if (busy || disabled) return false;
    setBusy(true);
    setError(null);
    try {
      onChange(await request());
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expireSession();
      setError(errorText(e));
      load();
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function choose(serialCode: string) {
    setPending(serialCode);
    await run(() => api.post<OrderView>(`/api/orders/${order.id}/voucher`, { serialCode }));
    setPending(null);
  }
  async function remove(ownershipId: string) {
    setPending(ownershipId);
    await run(() => api<OrderView>(`/api/orders/${order.id}/voucher`, { method: "DELETE", body: { ownershipId } }));
    setPending(null);
  }

  const canAdd = quote?.state === "open";
  // a full order draws no sheet: close it, so it does not reopen after a voucher is removed
  if (open && !canAdd) setOpen(false);
  const usableCount = quote?.options.filter((option) => option.discountMinor !== null).length ?? 0;
  if (selected.length === 0 && !canAdd) return null;

  return (
    <div className="flex flex-col gap-3">
      {selected.length > 0 && (
        <section aria-labelledby="use-voucher" className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4">
          <h3
            id="use-voucher"
            className="flex items-center justify-between gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          >
            <span className="flex items-center gap-2">
              <TicketPercent className="size-4 text-primary" aria-hidden />
              {selected.length === 1 ? "Voucher" : "Vouchers"}
            </span>
            {quote && quote.max > 0 && (
              <span className="tabular-nums">
                {selected.length} of {quote.max}
              </span>
            )}
          </h3>
          <ul className="flex flex-col divide-y">
            {selected.map((voucher) => (
              <li key={voucher.ownershipId} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <span className="min-w-0 truncate font-semibold">{voucher.title}</span>
                <span className="flex shrink-0 items-center gap-1">
                  <span className="font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                    −{formatVnd(voucher.discountMinor)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void remove(voucher.ownershipId)}
                    disabled={busy || disabled}
                    aria-label={`Remove ${voucher.title}`}
                  >
                    {pending === voucher.ownershipId ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            {selected.length === 1 ? "Used when you pay" : "All used together when you pay"}. Until then you can
            remove {selected.length === 1 ? "it" : "them"}.
          </p>
          {error && !open && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </section>
      )}
      {canAdd && quote && (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" size="lg" className="h-11 w-full" disabled={disabled}>
              <TicketPercent aria-hidden />
              {selected.length === 0 ? "Apply vouchers" : "Add another voucher"}
              {usableCount > 0 && (
                <span className="rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-foreground tabular-nums">
                  {usableCount}
                </span>
              )}
            </Button>
          </SheetTrigger>
          <SheetContent className="flex flex-col">
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                <TicketPercent className="size-4" aria-hidden /> Use vouchers
              </SheetTitle>
              <SheetDescription>
                Stack up to {quote.max}, one of each kind ({quote.count} added). You can remove them again before
                you pay.
              </SheetDescription>
            </SheetHeader>
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4">
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              {quote.options.length === 0 ? (
                <p className="text-sm text-muted-foreground">You have no vouchers ready to use. Get one in Vouchers.</p>
              ) : (
                <ul className="flex flex-col gap-3" aria-label="Your vouchers">
                  {quote.options.map((option) => {
                    const discount = option.discountMinor;
                    return (
                      <VoucherTicket
                        key={option.ownershipId}
                        stubWidth="7.5rem"
                        className={discount === null ? "opacity-60" : undefined}
                        stub={
                          discount === null ? (
                            <span className="text-xs text-muted-foreground">Can&apos;t be added</span>
                          ) : (
                            <>
                              <span className="text-sm font-semibold tabular-nums">−{formatVnd(discount)}</span>
                              <Button
                                size="sm"
                                onClick={() => void choose(option.serialCode)}
                                disabled={busy || disabled}
                                aria-label={`Apply ${option.title}`}
                              >
                                {pending === option.serialCode && <Loader2 className="animate-spin" aria-hidden />}
                                Apply
                              </Button>
                            </>
                          )
                        }
                      >
                        <div className="flex min-w-0 flex-col gap-1">
                          <span className="text-sm font-semibold">{option.title}</span>
                          {option.reason ? (
                            <span className="text-xs text-muted-foreground">{option.reason}</span>
                          ) : (
                            <span className="truncate font-mono text-xs text-muted-foreground">{option.serialCode}</span>
                          )}
                        </div>
                      </VoucherTicket>
                    );
                  })}
                </ul>
              )}
            </div>
            <SheetFooter>
              <p className="text-xs text-muted-foreground">
                Amount-off vouchers come off first, then each percent off what&apos;s left. Vouchers come before points
                and don&apos;t cover shipping. They are used only when you pay.
              </p>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
