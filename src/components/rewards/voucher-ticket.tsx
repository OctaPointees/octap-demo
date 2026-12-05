import type { CSSProperties, ReactNode } from "react";

import { cn } from "cn";

/**
 * One voucher drawn as a ticket stub (`.ticket` in globals.css): the details on the left, and
 * the tear-off stub on the right for its status and actions. Render it inside a `<ul>`.
 */
export function VoucherTicket({
  stub,
  stubWidth,
  className,
  children,
}: {
  stub: ReactNode;
  /** The stub's width, e.g. "7rem"; the tear line and notches follow it. Defaults to 11rem. */
  stubWidth?: string;
  className?: string;
  children: ReactNode;
}) {
  // a custom property in inline style: React's CSSProperties has no key for it
  const style = stubWidth ? ({ "--ticket-stub": stubWidth } as CSSProperties) : undefined;
  return (
    <li className={cn("ticket-outline", className)}>
      <div className="ticket flex bg-card" style={style}>
        <div className="flex min-w-0 flex-1 items-center gap-4 py-4 pr-4 pl-6">{children}</div>
        <div className="relative flex w-(--ticket-stub) shrink-0 flex-col items-center justify-center gap-2 px-3 py-4 text-center">
          <span className="absolute inset-y-3 left-0 border-l-2 border-dashed" aria-hidden />
          {stub}
        </div>
      </div>
    </li>
  );
}
