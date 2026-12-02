"use client";

import { Check, ShoppingBag } from "lucide-react";
import { useEffect, useState } from "react";

import { addToCart, MAX_QTY_PER_PRODUCT, useCart } from "@/components/cart/cart-store";
import { Button } from "@/components/ui/button";

interface AddToCartButtonProps {
  productId: string;
  name: string;
  priceMinor: number;
  imageUrl: string;
  className?: string;
}

export function AddToCartButton({ className, ...props }: AddToCartButtonProps) {
  const { lines } = useCart();
  const [added, setAdded] = useState(false);
  const inCart = lines.find((line) => line.productId === props.productId)?.qty ?? 0;
  const full = inCart >= MAX_QTY_PER_PRODUCT;

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(false), 1200);
    return () => window.clearTimeout(timer);
  }, [added]);

  return (
    <Button
      size="sm"
      className={className}
      variant={added ? "secondary" : "default"}
      disabled={full}
      onClick={() => {
        addToCart(props);
        setAdded(true);
      }}
      aria-label={`Add ${props.name} to cart`}
    >
      {added ? <Check aria-hidden /> : <ShoppingBag aria-hidden />}
      {full ? "Max in cart" : added ? "Added" : "Add to cart"}
    </Button>
  );
}
