import { SessionExpiredNotice } from "@/components/auth/session-expired-notice";
import { OrdersView } from "@/components/orders/orders-view";

export const metadata = { title: "Your orders | Thread & Co." };

/** The customer's order history. It is read in the browser: the API needs the customer's OctaP token. */
export default function OrdersPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <SessionExpiredNotice />
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Your orders</h1>
      <OrdersView />
    </div>
  );
}
