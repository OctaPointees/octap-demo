"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";

import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { MAX_QTY_PER_PRODUCT, useCart } from "@/components/cart/cart-store";
import { cn } from "cn";
import { compareSizes, type ProductDetail } from "@/lib/catalog";
import { formatVnd } from "@/lib/money";

/**
 * Picks a colour, then a size, then how many, and adds that variant to the cart. Sold-out choices
 * stay visible. The price sits between the choices and the add button.
 */
export function VariantPicker({ product }: { product: ProductDetail }) {
  const colors = [...new Map(product.variants.map((v) => [v.color, v.colorHex]))].map(([name, hex]) => ({ name, hex }));
  const firstInStock = product.variants.find((v) => v.stock > 0);
  const [color, setColor] = useState(firstInStock?.color ?? colors[0]?.name ?? "");
  const sizes = product.variants.filter((v) => v.color === color).sort((a, b) => compareSizes(a.size, b.size));
  const oneSize = sizes.length === 1;
  const [size, setSize] = useState<string | null>(oneSize ? sizes[0].size : null);

  const variant = sizes.find((v) => v.size === size) ?? null;

  const { lines } = useCart();
  const [qty, setQty] = useState(1);
  const inCart = variant ? (lines.find((line) => line.variantId === variant.id)?.qty ?? 0) : 0;
  // what can still go in the cart: the stock and the per-item cap, less what's already there
  const limit = variant ? Math.min(variant.stock, MAX_QTY_PER_PRODUCT) : 0;
  const maxQty = Math.max(1, limit - inCart);
  const shownQty = Math.min(qty, maxQty);

  function chooseColor(next: string) {
    setColor(next);
    const options = product.variants.filter((v) => v.color === next);
    // keep the size if the new colour has it, otherwise ask again (or pick the only one)
    setSize((current) =>
      options.length === 1 ? options[0].size : options.some((v) => v.size === current) ? current : null,
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm text-muted-foreground">
          Colour: <span className="font-medium text-foreground">{color}</span>
        </legend>
        <div className="flex flex-wrap gap-3">
          {colors.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => chooseColor(c.name)}
              aria-pressed={c.name === color}
              aria-label={c.name}
              title={c.name}
              className={cn(
                "size-9 rounded-full border border-foreground/20 ring-offset-2 ring-offset-background transition-shadow",
                c.name === color ? "ring-2 ring-foreground" : "hover:ring-1 hover:ring-foreground/40",
              )}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
      </fieldset>

      {!oneSize && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm text-muted-foreground">
            Size: <span className="font-medium text-foreground">{size ?? "choose one"}</span>
          </legend>
          <div className="flex flex-wrap gap-3">
            {sizes.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setSize(v.size)}
                disabled={v.stock === 0}
                aria-pressed={v.size === size}
                className={cn(
                  "h-11 min-w-11 border px-2 text-sm font-bold transition-colors",
                  v.size === size
                    ? "border-foreground bg-foreground text-background outline-2 outline-offset-2 outline-foreground"
                    : "border-foreground/40 hover:border-foreground",
                  v.stock === 0 && "cursor-not-allowed text-muted-foreground line-through opacity-60",
                )}
              >
                {v.size}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <p className="font-heading text-3xl font-extrabold tracking-tight tabular-nums">
        {formatVnd(product.priceMinor)}
      </p>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="flex h-12 items-center justify-between gap-2 rounded-full bg-muted px-2 sm:w-36">
          <button
            type="button"
            onClick={() => setQty(shownQty - 1)}
            disabled={shownQty <= 1}
            aria-label="One less"
            className="flex size-9 items-center justify-center rounded-full hover:bg-background disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <Minus className="size-4" aria-hidden />
          </button>
          <span className="w-8 text-center text-base tabular-nums" aria-label="Quantity" aria-live="polite">
            {shownQty}
          </span>
          <button
            type="button"
            onClick={() => setQty(shownQty + 1)}
            disabled={shownQty >= maxQty}
            aria-label="One more"
            className="flex size-9 items-center justify-center rounded-full hover:bg-background disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <Plus className="size-4" aria-hidden />
          </button>
        </div>
        <AddToCartButton
          className="h-12 flex-1 rounded-full text-base"
          stock={variant?.stock ?? 0}
          qty={shownQty}
          onAdded={() => setQty(1)}
          item={
            variant
              ? {
                  variantId: variant.id,
                  productId: product.id,
                  slug: product.slug,
                  name: product.name,
                  size: variant.size,
                  color: variant.color,
                  priceMinor: product.priceMinor,
                  imageUrl: product.imageUrl,
                }
              : null
          }
        />
      </div>

      <p className="-mt-3 text-sm text-muted-foreground" role="status">
        {!variant
          ? "Choose a size to see what's in stock."
          : variant.stock === 0
            ? "Sold out in this size and colour."
            : inCart >= limit
              ? limit === variant.stock
                ? `All ${limit} in stock are in your cart.`
                : `Your cart has ${limit}, the most you can order of one item.`
              : variant.stock <= 3
                ? `Only ${variant.stock} left.`
                : "In stock."}
      </p>
    </div>
  );
}
