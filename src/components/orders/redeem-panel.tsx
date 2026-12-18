"use client";

import { OctapAuthError } from "@octap/browser-sdk";
import { Coins, Loader2, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { useRefreshMember } from "@/components/auth/member-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { api, ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/money";
import type {
  OrderView,
  RedeemErrorCode,
  RedeemQuote,
  ReserveResponse,
} from "@/lib/orders/types";
import { signingProblem } from "@/lib/octap/signing-errors";
import { formatPoints } from "@/lib/points";

const POLL_MS = 3000;

type Step =
  | { kind: "choose" }
  | { kind: "reserving" }
  | { kind: "approve"; reservation: ReserveResponse }
  | { kind: "signing"; reservation: ReserveResponse }
  | { kind: "checking" };

interface Notice {
  tone: "info" | "error";
  title: string;
  body: string;
}

const SIGN_OUT_CODES = new Set([
  "session-expired",
  "token-expired",
  "not-signed-in",
]);

interface RedeemPanelProps {
  orderId: string;
  /** The order with the discount on it, after a successful redemption. */
  onApplied: (order: OrderView) => void;
  /** True while a redemption is under way, so the page can hold back payment. */
  onBusyChange: (busy: boolean) => void;
}

/**
 * "Use points" at checkout. The customer chooses an amount, the server reserves it,
 * the customer's own signed-in session approves (signs) it on this device, and the
 * server finalizes it. Cancelling, or any failure, leaves normal checkout as it was.
 */
export function RedeemPanel({
  orderId,
  onApplied,
  onBusyChange,
}: RedeemPanelProps) {
  const { auth, expireSession } = useAuth();
  const refreshMember = useRefreshMember();
  const [quote, setQuote] = useState<RedeemQuote | null>(null);
  const [points, setPoints] = useState(0);
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [notice, setNotice] = useState<Notice | null>(null);

  const busy = step.kind !== "choose";
  useEffect(
    () => onBusyChange(busy || quote?.state === "checking"),
    [busy, quote?.state, onBusyChange],
  );
  // A successful approve swaps this panel out in the same render, before the effect above can
  // report idle; clear the flag on unmount so the order page's Pay button is not left disabled.
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const fetchQuote = useCallback(
    (isActive: () => boolean = () => true) =>
      api.get<RedeemQuote>(`/api/orders/${orderId}/redeem`).then(
        (next) => {
          if (!isActive()) return;
          setQuote(next);
          setPoints((current) => Math.min(current, next.maxPoints));
          if (next.state === "applied") {
            // a redemption that was being checked has landed: show the order with its discount
            void api
              .get<OrderView>(`/api/orders/${orderId}`)
              .then(onApplied, () => undefined);
            void refreshMember();
          }
          if (next.state !== "checking")
            setStep((s) => (s.kind === "checking" ? { kind: "choose" } : s));
        },
        (error: unknown) => {
          if (!isActive()) return;
          if (error instanceof ApiError && error.status === 401)
            expireSession();
        },
      ),
    [orderId, onApplied, refreshMember, expireSession],
  );

  useEffect(() => {
    let active = true;
    void fetchQuote(() => active);
    return () => {
      active = false;
    };
  }, [fetchQuote]);

  const checking = step.kind === "checking" || quote?.state === "checking";
  useEffect(() => {
    if (!checking) return;
    const timer = window.setInterval(() => void fetchQuote(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [checking, fetchQuote]);

  function showApiError(error: unknown) {
    if (error instanceof ApiError) {
      if (error.status === 401) expireSession();
      const code = (error.body as { error?: RedeemErrorCode } | null)?.error;
      if (code === "checking") {
        setStep({ kind: "checking" });
        setNotice(null);
        return;
      }
      setNotice({
        tone: code === "reservation_expired" ? "info" : "error",
        title: titleFor(code),
        body: error.message,
      });
    } else {
      setNotice({
        tone: "error",
        title: "Something went wrong",
        body: error instanceof Error ? error.message : String(error),
      });
    }
    setStep({ kind: "choose" });
    void fetchQuote();
  }

  async function reserve() {
    if (busy || points < 1) return;
    setNotice(null);
    setStep({ kind: "reserving" });
    try {
      const reservation = await api.post<ReserveResponse>(
        `/api/orders/${orderId}/redeem/reserve`,
        { points },
      );
      setStep({ kind: "approve", reservation });
    } catch (error) {
      showApiError(error);
    }
  }

  function decline() {
    setStep({ kind: "choose" });
    setNotice({
      tone: "info",
      title: "No points were spent",
      body: "You can pay the full amount. The reserved points return to your balance within 30 minutes.",
    });
    void fetchQuote();
  }

  async function approve(reservation: ReserveResponse) {
    if (!auth) return;
    setStep({ kind: "signing", reservation });
    let signature: string;
    try {
      signature = await auth.signTransaction(reservation.transactionBytes);
    } catch (error) {
      // Cancelled in OctaP's own confirmation: the same as Cancel here, nothing was spent.
      if (error instanceof OctapAuthError && (error.code as string) === "signing-declined") {
        decline();
        return;
      }
      if (error instanceof OctapAuthError && SIGN_OUT_CODES.has(error.code)) {
        expireSession();
        setNotice({
          tone: "error",
          title: "Session expired",
          body: "Sign in again, then use your points.",
        });
      } else if (error instanceof OctapAuthError && signingProblem(error.code)) {
        setNotice({ tone: "error", ...signingProblem(error.code)! });
      } else {
        setNotice({
          tone: "error",
          title: "Could not approve on this device",
          body: error instanceof Error ? error.message : String(error),
        });
      }
      setStep({ kind: "choose" });
      return;
    }
    try {
      const order = await api.post<OrderView>(
        `/api/orders/${orderId}/redeem/finalize`,
        {
          digest: reservation.digest,
          signature,
        },
      );
      setStep({ kind: "choose" });
      setNotice(null);
      onApplied(order);
      void refreshMember();
      void fetchQuote();
    } catch (error) {
      showApiError(error);
    }
  }

  if (!quote) return <Skeleton className="h-24 w-full" />;
  if (quote.state === "applied" || quote.state === "closed") return null;

  const discount = points * quote.pointValueMinor;

  return (
    <section
      aria-labelledby="use-points"
      className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          id="use-points"
          className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          <Coins className="size-4 text-amber-600" aria-hidden />
          Use points
        </h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatPoints(quote.confirmedBalance)} pts available · 1 pt ={" "}
          {formatVnd(quote.pointValueMinor)}
        </span>
      </div>

      {notice && (
        <Alert variant={notice.tone === "error" ? "destructive" : "default"}>
          <AlertTitle>{notice.title}</AlertTitle>
          <AlertDescription>{notice.body}</AlertDescription>
        </Alert>
      )}

      {checking ? (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Checking your points approval… Payment waits until it is confirmed.
        </p>
      ) : step.kind === "approve" || step.kind === "signing" ? (
        <div className="flex flex-col gap-3 rounded-md bg-muted/60 p-3">
          <p className="flex items-start gap-2 text-sm">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-emerald-600"
              aria-hidden
            />
            <span>
              Approve spending{" "}
              <strong className="tabular-nums">
                {formatPoints(step.reservation.pointsAmount)}
              </strong>{" "}
              points for{" "}
              <strong className="tabular-nums">
                {formatVnd(step.reservation.discountMinor)}
              </strong>{" "}
              off this order. Your account signs it on this device; the store
              can&apos;t spend your points without it.
            </span>
          </p>
          <div className="flex gap-2">
            <Button
              onClick={() => void approve(step.reservation)}
              disabled={step.kind === "signing"}
            >
              {step.kind === "signing" && (
                <Loader2 className="animate-spin" aria-hidden />
              )}
              {step.kind === "signing" ? "Approving…" : "Approve"}
            </Button>
            <Button
              variant="outline"
              onClick={decline}
              disabled={step.kind === "signing"}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : !quote.creditAccountOpen ? (
        <p className="text-sm text-muted-foreground">
          Your points account opens with your first earn. Place an order to
          earn, then use points next time.
        </p>
      ) : quote.maxPoints < 1 ? (
        <p className="text-sm text-muted-foreground">
          You have no confirmed points to use yet.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <Slider
            min={0}
            max={quote.maxPoints}
            step={1}
            value={[points]}
            onValueChange={([value]) => setPoints(value ?? 0)}
            aria-label="Points to use"
            disabled={busy}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm tabular-nums">
              Exchanging {formatPoints(points)}
              {" pts for "}
              {formatVnd(discount)} off
            </span>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPoints(quote.maxPoints)}
                disabled={busy}
              >
                Max
              </Button>
              <Button
                size="sm"
                onClick={() => void reserve()}
                disabled={busy || points < 1}
              >
                {step.kind === "reserving" && (
                  <Loader2 className="animate-spin" aria-hidden />
                )}
                Use {formatPoints(points)} points
              </Button>
            </div>
          </div>
          {quote.heldPoints != null && (
            <p className="text-xs text-muted-foreground">
              {formatPoints(quote.heldPoints)} points are held by an approval
              you didn&apos;t finish. Choose the same amount to continue it;
              otherwise they return to your balance within 30 minutes.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function titleFor(code: RedeemErrorCode | undefined): string {
  switch (code) {
    case "not_enough_points":
      return "Not enough confirmed points";
    case "no_credit_account":
      return "No points account yet";
    case "reservation_expired":
      return "The approval expired";
    case "license":
      return "Points are unavailable";
    case "redeem_failed":
      return "The points were not spent";
    default:
      return "Could not use points";
  }
}
