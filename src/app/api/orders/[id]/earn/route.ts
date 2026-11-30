import { requireMember } from "@/lib/octap/customer";
import { noStore, orderErrorResponse } from "@/lib/orders/http";
import { retryEarn } from "@/lib/orders/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tries the earn again after a failed one (new idempotency key). Does nothing otherwise. */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/earn">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    return Response.json(await retryEarn(id, member.memberId), { headers: noStore });
  } catch (error) {
    return orderErrorResponse(error);
  }
}
