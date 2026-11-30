import { requireMember } from "@/lib/octap/customer";
import { noStore, orderErrorResponse } from "@/lib/orders/http";
import { getOrderForMember } from "@/lib/orders/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The customer's order, with its earn brought up to date from OctaP. */
export async function GET(req: Request, ctx: RouteContext<"/api/orders/[id]">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    return Response.json(await getOrderForMember(id, member.memberId), { headers: noStore });
  } catch (error) {
    return orderErrorResponse(error);
  }
}
