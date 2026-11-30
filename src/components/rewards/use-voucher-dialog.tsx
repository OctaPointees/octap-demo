"use client";

import { OctapAuthError } from "@octap/browser-sdk";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { useMember } from "@/components/auth/member-provider";
import { errorText, notifyRewardsChanged } from "@/components/rewards/rewards-client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, ApiError } from "@/lib/api";
import { describeDiscount, type MemberVoucher, type UseView } from "@/lib/rewards/types";

type UseStep =
  | { kind: "confirm" }
  | { kind: "preparing" }
  | { kind: "signing" }
  | { kind: "done"; digest: string }
  | { kind: "error"; message: string };

const SIGN_IN_AGAIN = new Set(["not-signed-in", "session-expired", "token-expired"]);

/**
 * Uses one voucher: shows which voucher it is, the server prepares the use, and this device
 * signs it. Only that signature marks the voucher used.
 */
export function UseVoucherDialog({
  voucher,
  onOpenChange,
}: {
  voucher: MemberVoucher | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { auth, expireSession } = useAuth();
  const { refresh } = useMember();
  const [step, setStep] = useState<UseStep>({ kind: "confirm" });
  const busy = step.kind === "preparing" || step.kind === "signing";

  const close = (open: boolean) => {
    if (busy) return;
    onOpenChange(open);
    if (!open) setStep({ kind: "confirm" });
  };

  async function confirmUse() {
    if (!auth || !voucher) return;
    setStep({ kind: "preparing" });
    let use: UseView;
    try {
      use = await api.post<UseView>("/api/vouchers/use", { serialCode: voucher.serialCode });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expireSession();
      setStep({ kind: "error", message: errorText(error) });
      notifyRewardsChanged();
      return;
    }

    setStep({ kind: "signing" });
    try {
      const used = await auth.signAndFinalizeVoucherUse(use);
      setStep({ kind: "done", digest: used.blockchainDigest });
    } catch (error) {
      if (error instanceof OctapAuthError && SIGN_IN_AGAIN.has(error.code)) {
        setStep({ kind: "error", message: "Your session ended. Sign in again, then use the voucher." });
      } else if (error instanceof OctapAuthError && error.code === "outcome-unknown") {
        setStep({
          kind: "error",
          message: "We couldn't tell whether the use went through. Check My vouchers before trying again.",
        });
      } else {
        setStep({ kind: "error", message: errorText(error) });
      }
    } finally {
      notifyRewardsChanged();
      void refresh();
    }
  }

  const discount = voucher ? describeDiscount(voucher.discountType, voucher.discountValue) : null;

  return (
    <Dialog open={voucher !== null} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{step.kind === "done" ? "Voucher used" : "Use this voucher?"}</DialogTitle>
          <DialogDescription>
            {step.kind === "done"
              ? "It's marked used on-chain. The store applies the benefit when OctaP confirms it."
              : "Your device signs the use. A voucher works once, so it can't be used again afterwards."}
          </DialogDescription>
        </DialogHeader>

        {voucher && (
          <div className="rounded-lg border p-4">
            <p className="font-medium">{voucher.title}</p>
            {discount && <p className="text-sm text-primary">{discount}</p>}
            <p className="mt-2 text-xs text-muted-foreground">
              Code <code className="font-mono">{voucher.serialCode}</code>
            </p>
          </div>
        )}

        {step.kind === "done" && (
          <p className="flex items-start gap-1.5 text-sm text-emerald-700 dark:text-emerald-400" role="status">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Transaction <code className="font-mono break-all">{step.digest}</code>
            </span>
          </p>
        )}
        {step.kind === "error" && (
          <p className="text-sm text-destructive" role="alert">
            {step.message}
          </p>
        )}

        <DialogFooter>
          {step.kind === "done" || step.kind === "error" ? (
            <Button onClick={() => close(false)}>Close</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={() => void confirmUse()} disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                {step.kind === "preparing" ? "Preparing…" : step.kind === "signing" ? "Signing…" : "Use voucher"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
