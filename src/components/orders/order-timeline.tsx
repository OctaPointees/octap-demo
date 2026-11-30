import { CheckCircle2, Circle, Loader2, MinusCircle, XCircle } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { OrderView } from "@/lib/orders/types";
import { formatPoints } from "@/lib/points";

type StepState = "done" | "current" | "failed" | "skipped" | "todo";

interface Step {
  label: string;
  state: StepState;
  detail?: ReactNode;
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
        detail: earn.points != null ? `${formatPoints(earn.points)} points` : undefined,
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

const ICONS: Record<StepState, ReactNode> = {
  done: <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />,
  current: <Loader2 className="size-5 animate-spin text-amber-600" aria-hidden />,
  failed: <XCircle className="size-5 text-destructive" aria-hidden />,
  skipped: <MinusCircle className="size-5 text-muted-foreground" aria-hidden />,
  todo: <Circle className="size-5 text-muted-foreground/50" aria-hidden />,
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
        <li key={step.label} className="relative flex gap-3 pb-5 last:pb-0">
          {index < all.length - 1 && (
            <span
              aria-hidden
              className={cn(
                "absolute top-6 left-2.5 h-[calc(100%-1.5rem)] w-px -translate-x-1/2",
                step.state === "done" ? "bg-emerald-600/40" : "bg-border",
              )}
            />
          )}
          <span className="relative z-10 bg-card">{ICONS[step.state]}</span>
          <div className="flex flex-col">
            <span className={cn("text-sm font-medium", step.state === "todo" && "text-muted-foreground")}>
              {step.label}
              <span className="sr-only">: {STATE_LABEL[step.state]}</span>
            </span>
            {step.detail && <span className="text-xs text-muted-foreground">{step.detail}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}
