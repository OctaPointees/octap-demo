"use client";

import { OctapAuthError } from "@octap/browser-sdk";
import { Loader2, TicketPercent } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { errorText, notifyRewardsChanged } from "@/components/rewards/rewards-client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import type { OrderView } from "@/lib/orders/types";
import type { OrderVoucherQuote } from "@/lib/orders/voucher-types";
import type { UseView } from "@/lib/rewards/types";

const SIGN_IN_AGAIN = new Set(["not-signed-in", "session-expired", "token-expired"]);
/** How long to wait for the chain to mark the voucher used before asking the customer to reload. */
const CONFIRM_ATTEMPTS = 15;
const CONFIRM_INTERVAL_MS = 2000;

type Step = { kind: "choose" } | { kind: "preparing" } | { kind: "signing" } | { kind: "confirming" };

interface VoucherPanelProps {
  orderId: string;
  onApplied: (order: OrderView) => void;
  onBusyChange: (busy: boolean) => void;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Uses one of the customer's vouchers on this order, before points. The customer's device signs the
 * use; once the chain marks the voucher used, the store takes its discount off the goods.
 */
export function VoucherPanel({ orderId, onApplied, onBusyChange }: VoucherPanelProps) {
  const { auth, expireSession } = useAuth();
  const [quote, setQuote] = useState<OrderVoucherQuote | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [error, setError] = useState<string | null>(null);

  const busy = step.kind !== "choose";
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  // unmounted when the voucher lands (the order page hides the panel): report it idle then
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const load = useCallback(() => {
    api.get<OrderVoucherQuote>(`/api/orders/${orderId}/voucher`).then(setQuote, (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) expireSession();
      setQuote({ state: "closed", options: [] });
    });
  }, [orderId, expireSession]);
  useEffect(load, [load]);

  async function confirm(ownershipId: string): Promise<void> {
    setStep({ kind: "confirming" });
    for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
      try {
        const order = await api.post<OrderView>(`/api/orders/${orderId}/voucher/apply`, { ownershipId });
        setStep({ kind: "choose" });
        onApplied(order);
        return;
      } catch (e) {
        const code = (e instanceof ApiError ? (e.body as { error?: string } | null)?.error : null) ?? null;
        if (code !== "confirming") throw e;
        await wait(CONFIRM_INTERVAL_MS);
      }
    }
    throw new Error("The voucher is taking a while to confirm. Reload the order: it is applied once confirmed.");
  }

  async function apply() {
    if (!auth || !chosen || busy) return;
    const option = quote?.options.find((o) => o.serialCode === chosen);
    if (!option) return;
    setError(null);
    try {
      setStep({ kind: "preparing" });
      const use = await api.post<UseView>(`/api/orders/${orderId}/voucher/prepare`, { serialCode: chosen });
      setStep({ kind: "signing" });
      try {
        await auth.signAndFinalizeVoucherUse(use);
      } catch (e) {
        // the use may have gone through anyway: the store checks the chain before applying
        if (!(e instanceof OctapAuthError && e.code === "outcome-unknown")) throw e;
      }
      await confirm(use.ownershipId);
    } catch (e) {
      if (e instanceof OctapAuthError && SIGN_IN_AGAIN.has(e.code)) {
        expireSession();
        setError("Your session ended. Sign in again, then use the voucher.");
      } else {
        setError(errorText(e));
      }
      setStep({ kind: "choose" });
      load();
    } finally {
      notifyRewardsChanged();
    }
  }

  if (!quote || quote.state !== "open") return null;
  const usable = quote.options.filter((o) => o.discountMinor !== null);

  return (
    <section aria-labelledby="use-voucher" className="flex flex-col gap-3 rounded-lg border p-4">
      <h3 id="use-voucher" className="flex items-center gap-2 font-semibold">
        <TicketPercent className="size-4" aria-hidden /> Use a voucher
      </h3>
      {quote.options.length === 0 ? (
        <p className="text-sm text-muted-foreground">You have no vouchers ready to use. Get one in Rewards.</p>
      ) : (
        <ul className="flex flex-col gap-2" role="radiogroup" aria-label="Your vouchers">
          {quote.options.map((option) => {
            const disabled = option.discountMinor === null || busy;
            const selected = chosen === option.serialCode;
            return (
              <li key={option.ownershipId}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => setChosen(option.serialCode)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 border px-3 py-2 text-left text-sm",
                    selected ? "border-foreground" : "border-foreground/20",
                    disabled && "cursor-not-allowed opacity-60",
                  )}
                >
                  <span className="flex flex-col">
                    <span className="font-medium">{option.title}</span>
                    <span className="text-xs text-muted-foreground">{option.reason ?? option.serialCode}</span>
                  </span>
                  {option.discountMinor !== null && (
                    <span className="font-semibold tabular-nums">−{formatVnd(option.discountMinor)}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {usable.length > 0 && (
        <Button onClick={() => void apply()} disabled={!chosen || busy} variant="outline">
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {step.kind === "preparing"
            ? "Preparing…"
            : step.kind === "signing"
              ? "Signing…"
              : step.kind === "confirming"
                ? "Confirming on-chain…"
                : "Use voucher"}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        A voucher comes before points and doesn&apos;t cover shipping. Once used, it can&apos;t be used again.
      </p>
    </section>
  );
}
