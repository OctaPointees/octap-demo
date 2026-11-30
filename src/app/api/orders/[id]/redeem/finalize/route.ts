import { requireMember } from "@/lib/octap/customer";
import { noStore, redeemErrorResponse } from "@/lib/orders/http";
import { finalizeRedemption } from "@/lib/orders/redeem";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sends the customer's signature; on success the discount is on the returned order. */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/redeem/finalize">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    const body: unknown = await req.json().catch(() => null);
    return Response.json(await finalizeRedemption(id, member.memberId, body), { headers: noStore });
  } catch (error) {
    return redeemErrorResponse(error);
  }
}
