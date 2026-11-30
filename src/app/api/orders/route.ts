import { requireMember } from "@/lib/octap/customer";
import { noStore, orderErrorResponse } from "@/lib/orders/http";
import { createOrder } from "@/lib/orders/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Creates a pending order from `{ items: [{ productId, qty }] }`. Prices come from the server. */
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
