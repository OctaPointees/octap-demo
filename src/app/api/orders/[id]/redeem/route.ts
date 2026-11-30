import { requireMember } from "@/lib/octap/customer";
import { noStore, redeemErrorResponse } from "@/lib/orders/http";
import { getRedeemQuote } from "@/lib/orders/redeem";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How many points this order can use, and where its redemption stands. */
export async function GET(req: Request, ctx: RouteContext<"/api/orders/[id]/redeem">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    return Response.json(await getRedeemQuote(id, member.memberId), { headers: noStore });
  } catch (error) {
    return redeemErrorResponse(error);
  }
}
