import type { OrderStatus } from "@/lib/orders/types";

/** How an order's status reads to the customer, on the order page and in the order history. */
export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Awaiting checkout",
  awaiting_payment: "Payment in progress",
  paid: "Paid",
  payment_failed: "Payment failed",
  refunded: "Refunded",
};
