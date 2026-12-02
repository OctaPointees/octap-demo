import Image from "next/image";
import Link from "next/link";

import { categoryLabel, type ProductSummary } from "@/lib/catalog";
import { formatVnd } from "@/lib/money";

/** One product tile. Sizes and colours are chosen on the product page, so the tile links there. */
export function ProductCard({ product }: { product: ProductSummary }) {
  return (
    <article className="group flex flex-col" data-product-id={product.id}>
      <Link href={`/products/${product.slug}`} className="flex flex-1 flex-col focus-visible:outline-none">
        <div className="relative aspect-square overflow-hidden bg-muted">
          <Image
            src={product.imageUrl}
            alt={product.name}
            fill
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
            className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
            unoptimized={product.imageUrl.endsWith(".svg")}
          />
          {!product.inStock && (
            <span className="absolute top-2 left-2 bg-foreground px-2 py-1 text-xs font-semibold text-background uppercase">
              Sold out
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-1 pt-3">
          <span className="text-xs tracking-wide text-muted-foreground uppercase">{categoryLabel(product.category)}</span>
          <h3 className="text-[15px] leading-snug font-semibold group-hover:underline">{product.name}</h3>
          <div className="mt-auto flex items-center justify-between gap-2 pt-2">
            <p className="text-lg font-bold tabular-nums">{formatVnd(product.priceMinor)}</p>
            <ul className="flex gap-1" aria-label={`${product.colors.length} colours`}>
              {product.colors.map((color) => (
                <li
                  key={color.name}
                  title={color.name}
                  className="size-3.5 rounded-full border border-foreground/20"
                  style={{ backgroundColor: color.hex }}
                />
              ))}
            </ul>
          </div>
        </div>
      </Link>
    </article>
  );
}
