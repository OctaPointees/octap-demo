"use client";

import { Activity, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { EmailLine } from "@/components/inspector/email-line";
import { OpRow, WebhookLine } from "@/components/inspector/op-row";
import { ACTIVITY_REFRESH_MS, useActivity } from "@/components/inspector/use-activity";
import { useInspectorEnabled } from "@/components/inspector/use-inspector-enabled";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function InspectorBody({ open }: { open: boolean }) {
  const { signedIn, data, error, fetchedAt } = useActivity(open);

  if (!signedIn) {
    return (
      <p className="px-4 py-8 text-center text-sm text-muted-foreground">
        Sign in to watch the OctaP calls the store makes for you.
      </p>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2 border-y bg-muted/30 px-4 py-1.5 font-mono text-[0.65rem] text-muted-foreground">
        <span className="relative flex size-1.5" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />
          <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
        </span>
        <span>LIVE · every {ACTIVITY_REFRESH_MS / 1000}s</span>
        {fetchedAt && <span className="ml-auto tabular-nums">updated {clock(fetchedAt)}</span>}
      </div>
      {error && (
        <p role="alert" className="border-b bg-red-50 px-4 py-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200">
          Could not refresh: {error}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {!data ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : data.ops.length === 0 && data.otherWebhooks.length === 0 && data.emails.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            No OctaP calls yet. Sign-in checks, earns, redemptions and vouchers appear here as they happen.
          </p>
        ) : (
          <>
            <ul aria-label="OctaP calls, newest first">
              {data.ops.map((op) => (
                <OpRow key={op.id} op={op} />
              ))}
            </ul>
            {data.emails.length > 0 && (
              <section className="border-t px-4 py-3">
                <h3 className="mb-2 text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
                  Emails from the store
                </h3>
                <ul className="space-y-1.5">
                  {data.emails.map((email) => (
                    <EmailLine key={email.id} email={email} />
                  ))}
                </ul>
              </section>
            )}
            {data.otherWebhooks.length > 0 && (
              <section className="border-t px-4 py-3">
                <h3 className="mb-2 text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
                  Other webhooks
                </h3>
                <ul className="space-y-1">
                  {data.otherWebhooks.map((hook) => (
                    <WebhookLine key={hook.eventId} hook={hook} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}

/**
 * The SDK Inspector: a drawer that lists every OctaP call made for the signed-in
 * customer (method, idempotency key, status) with the webhooks that settled it.
 * It is non-modal, so the store stays usable while it is open; that is how it is
 * watched during a demo. It reads `/api/activity` only while open. Hidden from shoppers unless a
 * presenter turns it on (see `useInspectorEnabled`).
 */
export function InspectorDrawer() {
  const enabled = useInspectorEnabled();
  const [open, setOpen] = useState(false);

  if (!enabled) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="fixed right-4 bottom-4 z-40 gap-1.5 rounded-full bg-background/95 font-mono text-xs shadow-md backdrop-blur"
      >
        <Activity className="size-3.5" aria-hidden />
        SDK Inspector
      </Button>

      <Sheet open={open} onOpenChange={setOpen} modal={false}>
        <SheetContent
          side="right"
          className="w-full gap-0 p-0 sm:max-w-md data-[side=right]:sm:max-w-md data-[side=right]:lg:w-[max(28rem,33.333vw)]"
          onInteractOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <SheetHeader className="pr-12">
            <SheetTitle className="flex items-center gap-2 font-mono text-sm">
              <Activity className="size-4" aria-hidden />
              SDK Inspector
            </SheetTitle>
            <SheetDescription className="text-xs">
              Every OctaP call the store makes for you, and the webhooks that settle it. Newest first.
            </SheetDescription>
          </SheetHeader>
          {open && <InspectorBody open={open} />}
          <p className="flex items-center gap-1.5 border-t px-4 py-2 text-[0.65rem] text-muted-foreground">
            <ShieldCheck className="size-3" aria-hidden />
            API keys, tokens and signatures are never sent to this panel.
          </p>
        </SheetContent>
      </Sheet>
    </>
  );
}
