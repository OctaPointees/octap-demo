import { requireMember } from "@/lib/octap/customer";
import { noStore, orderErrorResponse } from "@/lib/orders/http";
import { payOrder } from "@/lib/orders/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts the payment. Safe to repeat: a second click returns the order as it stands. */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/pay">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    return Response.json(await payOrder(id, member.memberId), { headers: noStore });
  } catch (error) {
    return orderErrorResponse(error);
  }
}
