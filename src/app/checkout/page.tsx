import type { Metadata } from "next";

import { CheckoutView } from "@/components/checkout/checkout-view";

export const metadata: Metadata = { title: "Checkout | Thread & Co." };

export default function CheckoutPage() {
  return <CheckoutView />;
}
