"use client";

import { useState } from "react";

import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { cn } from "cn";
import { compareSizes, type ProductDetail } from "@/lib/catalog";

/** Picks a colour, then a size, and adds that variant to the cart. Sold-out choices stay visible. */
export function VariantPicker({ product }: { product: ProductDetail }) {
  const colors = [...new Map(product.variants.map((v) => [v.color, v.colorHex]))].map(([name, hex]) => ({ name, hex }));
  const firstInStock = product.variants.find((v) => v.stock > 0);
  const [color, setColor] = useState(firstInStock?.color ?? colors[0]?.name ?? "");
  const sizes = product.variants.filter((v) => v.color === color).sort((a, b) => compareSizes(a.size, b.size));
  const oneSize = sizes.length === 1;
  const [size, setSize] = useState<string | null>(oneSize ? sizes[0].size : null);

  const variant = sizes.find((v) => v.size === size) ?? null;

  function chooseColor(next: string) {
    setColor(next);
    const options = product.variants.filter((v) => v.color === next);
    // keep the size if the new colour has it, otherwise ask again (or pick the only one)
    setSize((current) =>
      options.length === 1 ? options[0].size : options.some((v) => v.size === current) ? current : null,
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">
          Colour: <span className="font-normal">{color}</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {colors.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => chooseColor(c.name)}
              aria-pressed={c.name === color}
              aria-label={c.name}
              title={c.name}
              className={cn(
                "size-9 rounded-full border-2 transition-shadow",
                c.name === color ? "border-foreground ring-2 ring-foreground/20" : "border-foreground/15",
              )}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
      </fieldset>

      {!oneSize && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">Size</legend>
          <div className="flex flex-wrap gap-2">
            {sizes.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setSize(v.size)}
                disabled={v.stock === 0}
                aria-pressed={v.size === size}
                className={cn(
                  "min-w-12 border px-3 py-2 text-sm font-medium transition-colors",
                  v.size === size ? "border-foreground bg-foreground text-background" : "border-foreground/25",
                  v.stock === 0 && "cursor-not-allowed text-muted-foreground line-through opacity-60",
                )}
              >
                {v.size}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <p className="text-sm" role="status">
        {!variant
          ? "Choose a size to see what's in stock."
          : variant.stock === 0
            ? "Sold out in this size and colour."
            : variant.stock <= 3
              ? `Only ${variant.stock} left.`
              : "In stock."}
      </p>

      <AddToCartButton
        className="w-full sm:w-auto"
        stock={variant?.stock ?? 0}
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
  );
}
