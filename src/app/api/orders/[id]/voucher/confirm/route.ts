import { requireMember } from "@/lib/octap/customer";
import { noStore, voucherErrorResponse } from "@/lib/orders/http";
import { confirmOrderVoucher } from "@/lib/orders/voucher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** After signing: marks the voucher used on the order. 409 `confirming` until the chain says so. */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/voucher/confirm">) {
  try {
    const member = await requireMember(req);
    const { id } = await ctx.params;
    return Response.json(await confirmOrderVoucher(id, member.memberId), { headers: noStore });
  } catch (error) {
    return voucherErrorResponse(error);
  }
}
