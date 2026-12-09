"use client";

import { OctapAuthError } from "@octap/browser-sdk";

import { signingProblem } from "@/lib/octap/signing-errors";
import { useCallback, useRef, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { errorText, useRefreshRewards, waitForClaim } from "@/components/rewards/rewards-client";
import { api, ApiError } from "@/lib/api";
import type { ClaimView } from "@/lib/rewards/types";

export type ClaimStep =
  | { kind: "idle" }
  | { kind: "reserving" }
  | { kind: "signing" }
  | { kind: "confirming" }
  | { kind: "done"; claim: ClaimView }
  | { kind: "pending"; message: string }
  | { kind: "error"; message: string };

const SIGN_IN_AGAIN = new Set(["not-signed-in", "session-expired", "token-expired"]);

/**
 * Buys one voucher: the server reserves the claim, this device signs it, then the claim is
 * followed until the chain moves it from RESERVED to AVAILABLE. A RESERVED claim is shown as
 * pending, never as owned. `claim()` resolves to true when the voucher is now the member's.
 */
export function useClaim(voucherId: string) {
  const { auth, expireSession } = useAuth();
  const refreshRewards = useRefreshRewards();
  const [step, setStep] = useState<ClaimStep>({ kind: "idle" });
  // one claim at a time from this button; a second tab is handled by the server's key
  const running = useRef(false);

  const claim = useCallback(async (): Promise<boolean> => {
    if (!auth || running.current) return false;
    running.current = true;
    try {
      setStep({ kind: "reserving" });
      let reserved: ClaimView;
      try {
        reserved = await api.post<ClaimView>(`/api/vouchers/${voucherId}/claim`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) expireSession();
        setStep({ kind: "error", message: errorText(error) });
        return false;
      }

      if (reserved.status === "RESERVED" && reserved.transactionBytes) {
        setStep({ kind: "signing" });
        try {
          await auth.signAndFinalize(reserved);
        } catch (error) {
          if (error instanceof OctapAuthError && SIGN_IN_AGAIN.has(error.code)) {
            setStep({ kind: "error", message: "Your session ended. Sign in again, then claim again." });
            return false;
          }
          const problem = error instanceof OctapAuthError ? signingProblem(error.code) : null;
          if (problem) {
            setStep({ kind: "error", message: `${problem.title}. ${problem.body}` });
            return false;
          }
          if (error instanceof OctapAuthError && error.code === "wrong-account") {
            setStep({ kind: "error", message: "This claim belongs to a different account." });
            return false;
          }
          // Any other failure may still have landed (outcome-unknown) or never left: read the
          // claim instead of guessing. Claiming again reuses the same key, so it can't charge twice.
        }
      }

      if (reserved.status === "RESERVED") {
        setStep({ kind: "confirming" });
        const settled = await waitForClaim(reserved.ownershipId);
        if (!settled || settled.status === "RESERVED") {
          setStep({
            kind: "pending",
            message: "Not confirmed yet. Press Claim again to finish it: you won't be charged twice.",
          });
          return false;
        }
        reserved = settled;
      }

      if (reserved.status === "AVAILABLE") {
        setStep({ kind: "done", claim: reserved });
        return true;
      }
      if (reserved.status === "CANCELLED")
        setStep({ kind: "error", message: "The claim was cancelled and no points were taken. You can try again." });
      else setStep({ kind: "error", message: `The claim ended as ${reserved.status}.` });
      return false;
    } catch (error) {
      setStep({ kind: "error", message: errorText(error) });
      return false;
    } finally {
      running.current = false;
      void refreshRewards();
    }
  }, [auth, voucherId, expireSession, refreshRewards]);

  const busy = step.kind === "reserving" || step.kind === "signing" || step.kind === "confirming";
  return { step, busy, claim, reset: () => setStep({ kind: "idle" }) };
}
