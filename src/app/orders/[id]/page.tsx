import type { Metadata } from "next";

import { OrderPage } from "@/components/orders/order-page";

export const metadata: Metadata = { title: "Your order | Thread & Co." };

/** The order is read in the browser: the API needs the customer's OctaP token. */
export default async function OrderRoute({ params }: PageProps<"/orders/[id]">) {
  const { id } = await params;
  return <OrderPage orderId={id} />;
}
