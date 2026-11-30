import { requireMember } from "@/lib/octap/customer";
import { noStore, redeemErrorResponse } from "@/lib/orders/http";
import { reserveRedemption } from "@/lib/orders/redeem";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reserves `{ points }` for this order and returns the transaction the customer signs. */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/redeem/reserve">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    const body: unknown = await req.json().catch(() => null);
    return Response.json(await reserveRedemption(id, member.memberId, body), { headers: noStore });
  } catch (error) {
    return redeemErrorResponse(error);
  }
}
