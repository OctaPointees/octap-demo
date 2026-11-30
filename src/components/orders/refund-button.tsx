"use client";

import { Loader2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { RefundResponse } from "@/app/api/orders/[id]/refund/route";
import { useAuth } from "@/components/auth/auth-provider";
import { useMember } from "@/components/auth/member-provider";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";

interface RefundButtonProps {
  orderId: string;
  /** The order's current status; the button only shows for `paid` orders. */
  status: string;
  /** Called after a successful refund, e.g. to reload the order. Defaults to router.refresh(). */
  onRefunded?: (result: RefundResponse) => void;
}

/**
 * "Refund order" for a paid order (OCT-391). Reverses the points the order earned
 * through POST /api/orders/:id/refund, then refreshes the balance.
 */
export function RefundButton({ orderId, status, onRefunded }: RefundButtonProps) {
  const router = useRouter();
  const { expireSession } = useAuth();
  const { refresh } = useMember();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  if (status !== "paid") return null;

  async function refund() {
    if (!window.confirm("Refund this order? The points it earned will be taken back.")) return;
    setPending(true);
    setMessage(null);
    try {
      const result = await api.post<RefundResponse>(`/api/orders/${orderId}/refund`);
      setMessage({
        tone: "info",
        text: result.alreadyRefunded ? "This order was already refunded." : "Order refunded. Points were taken back.",
      });
      void refresh();
      if (onRefunded) onRefunded(result);
      else router.refresh();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        expireSession();
        return;
      }
      setMessage({ tone: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="outline" onClick={() => void refund()} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Undo2 aria-hidden />}
        Refund order
      </Button>
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {message.text}
        </p>
      )}
    </div>
  );
}
