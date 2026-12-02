"use client";

import { Minus, Plus, X } from "lucide-react";
import Image from "next/image";

import { MAX_QTY_PER_PRODUCT, setQty, type CartLine } from "@/components/cart/cart-store";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/money";

/** The cart's lines with quantity controls. Shared by the cart sheet and the checkout page. */
export function CartLines({ lines, editable = true }: { lines: CartLine[]; editable?: boolean }) {
  return (
    <ul className="flex flex-col divide-y">
      {lines.map((line) => (
        <li key={line.variantId} className="flex items-center gap-3 py-3">
          <div className="relative size-14 shrink-0 overflow-hidden rounded-md bg-muted">
            <Image
              src={line.imageUrl}
              alt=""
              fill
              sizes="56px"
              className="object-cover"
              unoptimized={line.imageUrl.endsWith(".svg")}
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-sm font-medium">{line.name}</span>
            <span className="text-xs text-muted-foreground">
              {line.size} · {line.color}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">{formatVnd(line.priceMinor)}</span>
          </div>
          {editable ? (
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon-xs"
                onClick={() => setQty(line.variantId, line.qty - 1)}
                aria-label={`One less ${line.name}, ${line.size}, ${line.color}`}
              >
                <Minus aria-hidden />
              </Button>
              <span className="w-6 text-center text-sm tabular-nums" aria-label="Quantity">
                {line.qty}
              </span>
              <Button
                variant="outline"
                size="icon-xs"
                disabled={line.qty >= MAX_QTY_PER_PRODUCT}
                onClick={() => setQty(line.variantId, line.qty + 1)}
                aria-label={`One more ${line.name}, ${line.size}, ${line.color}`}
              >
                <Plus aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => setQty(line.variantId, 0)}
                aria-label={`Remove ${line.name}, ${line.size}, ${line.color}`}
              >
                <X aria-hidden />
              </Button>
            </div>
          ) : (
            <span className="text-sm text-muted-foreground tabular-nums">×{line.qty}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
