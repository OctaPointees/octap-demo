import { Check, Loader2, Minus, X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { OrderView } from "@/lib/orders/types";
import { formatPoints } from "@/lib/points";

type StepState = "done" | "current" | "failed" | "skipped" | "todo";

interface Step {
  label: string;
  state: StepState;
  detail?: ReactNode;
  /** The detail is points gained: shown in green. */
  positive?: boolean;
}

function steps(order: OrderView): Step[] {
  const paid = order.status === "paid" || order.status === "refunded";
  const { earn } = order;

  const paidStep: Step = {
    label: "Paid",
    state: paid ? "done" : order.status === "payment_failed" ? "failed" : order.status === "awaiting_payment" ? "current" : "todo",
    detail: order.status === "payment_failed" ? "The payment did not go through." : undefined,
  };

  const estimate = earn.estimatedPoints != null ? `About ${formatPoints(earn.estimatedPoints)} points` : undefined;
  let pendingStep: Step;
  let confirmedStep: Step;
  switch (earn.state) {
    case "skipped":
      pendingStep = { label: "Points pending", state: "skipped", detail: "Nothing was paid, so there is nothing to earn on." };
      confirmedStep = { label: "Points confirmed", state: "skipped" };
      break;
    case "checking":
      pendingStep = { label: "Points pending", state: "current", detail: "Checking the points for this order…" };
      confirmedStep = { label: "Points confirmed", state: "todo" };
      break;
    case "pending":
      pendingStep = { label: "Points pending", state: "current", detail: estimate };
      confirmedStep = { label: "Points confirmed", state: "todo" };
      break;
    case "confirmed":
    case "reversed":
      pendingStep = { label: "Points pending", state: "done", detail: estimate };
      confirmedStep = {
        label: earn.state === "reversed" ? "Points reversed" : "Points confirmed",
        state: "done",
        detail:
          earn.points != null
            ? `${earn.state === "reversed" ? "−" : "+"}${formatPoints(earn.points)} points`
            : undefined,
        positive: earn.state === "confirmed",
      };
      break;
    case "failed":
      pendingStep = { label: "Points pending", state: "failed", detail: "No points were earned." };
      confirmedStep = { label: "Points confirmed", state: "todo" };
      break;
    default:
      pendingStep = { label: "Points pending", state: "todo" };
      confirmedStep = { label: "Points confirmed", state: "todo" };
  }

  return [{ label: "Order placed", state: "done" }, paidStep, pendingStep, confirmedStep];
}

/** Each step's round marker. */
const MARKER: Record<StepState, { className: string; icon: ReactNode }> = {
  done: {
    className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    icon: <Check className="size-4" aria-hidden />,
  },
  current: {
    className: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    icon: <Loader2 className="size-4 animate-spin" aria-hidden />,
  },
  failed: { className: "bg-destructive/10 text-destructive", icon: <X className="size-4" aria-hidden /> },
  skipped: { className: "bg-muted text-muted-foreground", icon: <Minus className="size-4" aria-hidden /> },
  todo: {
    className: "bg-muted text-muted-foreground/50",
    icon: <span className="size-1.5 rounded-full bg-current" aria-hidden />,
  },
};

const STATE_LABEL: Record<StepState, string> = {
  done: "done",
  current: "in progress",
  failed: "failed",
  skipped: "skipped",
  todo: "not yet",
};

/** Order placed → Paid → Points pending → Points confirmed. */
export function OrderTimeline({ order }: { order: OrderView }) {
  return (
    <ol className="flex flex-col">
      {steps(order).map((step, index, all) => (
        <li key={step.label} className="relative flex gap-4 pb-6 last:pb-0">
          {index < all.length - 1 && (
            <span
              aria-hidden
              className={cn(
                "absolute top-9 left-4 h-[calc(100%-2.75rem)] w-px -translate-x-1/2",
                step.state === "done" ? "bg-emerald-600/40" : "bg-border",
              )}
            />
          )}
          <span
            className={cn(
              "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full",
              MARKER[step.state].className,
            )}
          >
            {MARKER[step.state].icon}
          </span>
          <div className="flex min-h-8 flex-col justify-center">
            <span
              className={cn(
                "text-base",
                step.state === "todo" || step.state === "skipped"
                  ? "text-muted-foreground"
                  : "font-semibold",
              )}
            >
              {step.label}
              <span className="sr-only">: {STATE_LABEL[step.state]}</span>
            </span>
            {step.detail && (
              <span
                className={cn(
                  "text-sm",
                  step.positive ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground",
                )}
              >
                {step.detail}
              </span>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
