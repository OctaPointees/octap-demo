import { requireMember } from "@/lib/octap/customer";
import { noStore, orderErrorResponse } from "@/lib/orders/http";
import { createOrder, listOrdersForMember } from "@/lib/orders/service";
import type { OrderSummary } from "@/lib/orders/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface OrderListResponse {
  orders: OrderSummary[];
}

/**
 * The signed-in customer's orders, newest first. The member comes from `verifyCustomer`, never
 * from the request, so a customer only ever sees their own.
 */
export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const body: OrderListResponse = { orders: await listOrdersForMember(member.memberId) };
    return Response.json(body, { headers: noStore });
  } catch (error) {
    return orderErrorResponse(error);
  }
}

/**
 * Creates a pending order from `{ items: [{ variantId, qty }], shipping: { recipientName, phone,
 * address } }`. Prices, the shipping fee and every total come from the server.
 */
export async function POST(req: Request) {
  try {
    const member = await requireMember(req);
    const body: unknown = await req.json().catch(() => null);
    const order = await createOrder(member.memberId, body);
    return Response.json(order, { status: 201, headers: noStore });
  } catch (error) {
    return orderErrorResponse(error);
  }
}
