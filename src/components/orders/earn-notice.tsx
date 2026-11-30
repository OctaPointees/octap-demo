import { Loader2, RotateCcw } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { EarnFailureReason, EarnView } from "@/lib/orders/types";

const FAILURE: Record<EarnFailureReason, { title: string; body: string }> = {
  budget: {
    title: "No points for this order",
    body: "The program's points budget is used up; the order is paid but no points were earned.",
  },
  license: {
    title: "No points for this order",
    body: "The store's OctaP license doesn't allow earning right now; the order is paid but no points were earned.",
  },
  too_small: {
    title: "No points for this order",
    body: "This order is too small to earn a point.",
  },
  chain: {
    title: "The points could not be recorded",
    body: "OctaP accepted the earn, but the chain did not confirm it. The order is paid; you can try again.",
  },
  other: {
    title: "No points for this order",
    body: "OctaP refused the earn. The order is paid.",
  },
};

interface EarnNoticeProps {
  earn: EarnView;
  retrying: boolean;
  onRetry: () => void;
}

/** The message under the timeline when the earn needs explaining. */
export function EarnNotice({ earn, retrying, onRetry }: EarnNoticeProps) {
  if (earn.state === "pending") {
    return (
      <p className="text-xs text-muted-foreground">
        Points stay pending until the chain confirms them. A first earn also opens your on-chain account, so it can
        take a little longer.
      </p>
    );
  }

  if (earn.state !== "failed" || !earn.reason) return null;
  const copy = FAILURE[earn.reason];
  return (
    <Alert variant={earn.reason === "too_small" ? "default" : "destructive"}>
      <AlertTitle>{copy.title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <p>{copy.body}</p>
        {earn.message && earn.reason === "other" && <p className="text-xs opacity-80">OctaP: {earn.message}</p>}
        {earn.canRetry && (
          <Button size="sm" variant="outline" onClick={onRetry} disabled={retrying}>
            {retrying ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />}
            Try earning again
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
