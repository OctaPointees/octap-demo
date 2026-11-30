import Image from "next/image";

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { formatVnd } from "@/lib/money";
import type { Product } from "@/lib/products";

/** One product tile. Checkout (OCT-387) adds the add-to-cart action in the footer. */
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
      <CardFooter className="justify-between">
        <span className="font-medium tabular-nums">{formatVnd(product.price_minor)}</span>
      </CardFooter>
    </Card>
  );
}
