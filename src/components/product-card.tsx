import Image from "next/image";

import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { formatVnd } from "@/lib/money";
import type { Product } from "@/lib/products";

/** One product tile, with its add-to-cart action. There is no separate product page. */
export function ProductCard({ product }: { product: Product }) {
  return (
    <article className="group flex flex-col" data-product-id={product.id}>
      <div className="relative aspect-square overflow-hidden bg-muted">
        <Image
          src={product.image_url}
          alt={product.name}
          fill
          sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
          className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
          unoptimized={product.image_url.endsWith(".svg")}
        />
      </div>
      <div className="flex flex-1 flex-col gap-1 pt-3">
        <h3 className="text-[15px] leading-snug font-semibold">{product.name}</h3>
        <p className="line-clamp-2 text-sm text-muted-foreground">{product.description}</p>
        <p className="mt-auto pt-2 text-lg font-bold tabular-nums">{formatVnd(product.price_minor)}</p>
      </div>
      <AddToCartButton
        className="mt-3 w-full border border-foreground bg-transparent text-foreground hover:bg-foreground hover:text-background"
        productId={product.id}
        name={product.name}
        priceMinor={product.price_minor}
        imageUrl={product.image_url}
      />
    </article>
  );
}
