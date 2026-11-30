import Image from "next/image";

import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { formatVnd } from "@/lib/money";
import type { Product } from "@/lib/products";

/** One product tile, with its add-to-cart action. There is no separate product page. */
export function ProductCard({ product }: { product: Product }) {
  return (
    <Card className="overflow-hidden pt-0" data-product-id={product.id}>
      <div className="relative aspect-[6/5] bg-muted">
        <Image
          src={product.image_url}
          alt={product.name}
          fill
          sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
          className="object-cover"
          unoptimized={product.image_url.endsWith(".svg")}
        />
      </div>
      <CardHeader>
        <CardTitle>{product.name}</CardTitle>
        <CardDescription className="line-clamp-2">{product.description}</CardDescription>
      </CardHeader>
      <CardContent className="mt-auto" />
      <CardFooter className="justify-between gap-2">
        <span className="font-medium tabular-nums">{formatVnd(product.price_minor)}</span>
        <AddToCartButton
          productId={product.id}
          name={product.name}
          priceMinor={product.price_minor}
          imageUrl={product.image_url}
        />
      </CardFooter>
    </Card>
  );
}
